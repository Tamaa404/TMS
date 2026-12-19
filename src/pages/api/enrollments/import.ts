import type { APIRoute } from 'astro';
import { eq, and } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { students, enrollments, classrooms, semesters } from '../../../db/schema';
import { parseTSV, parseBirthDate, type ImportRow, type RowError } from '../../../lib/tsv';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';

export const POST: APIRoute = async ({ locals, request }) => {
  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const classroomId = Number(body?.classroom_id);
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'classroom_id must be a positive integer', code: 'INVALID_CLASSROOM_ID' },
      { status: 422 },
    );
  }

  // Classroom access & active semester guard
  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

  const guard = await checkClassroomActive(db, classroomId);
  if (guard.notFound) {
    return Response.json(
      { error: 'Classroom not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }
  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  let validRows: ImportRow[] = [];
  const errors: RowError[] = [];

  if (typeof body?.tsv === 'string') {
    const parsed = parseTSV(body.tsv);
    validRows = parsed.valid;
    errors.push(...parsed.errors);
  } else if (Array.isArray(body?.rows)) {
    const rawRows = body.rows;
    if (rawRows.length > 100) {
      return Response.json(
        { error: 'maximum of 100 data rows per import', code: 'MAX_ROWS_EXCEEDED' },
        { status: 422 },
      );
    }

    const seenNIS = new Set<string>();
    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const line = i + 1;

      const no = Number(row?.no);
      const nis = String(row?.nis ?? '').trim();
      const name = String(row?.name ?? '').trim();

      if (!Number.isInteger(no) || no <= 0) {
        errors.push({ line, reason: 'No must be a positive integer' });
        continue;
      }
      if (!nis || nis.length > 20) {
        errors.push({ line, reason: 'NIS must be 1–20 characters' });
        continue;
      }
      if (!name || name.length > 100) {
        errors.push({ line, reason: 'Name must be 1–100 characters' });
        continue;
      }

      let birthDate: string | undefined;
      const rawDob = row?.birthDate ?? row?.birth_date;
      if (rawDob !== undefined && rawDob !== null && String(rawDob).trim() !== '') {
        const normalizedDob = parseBirthDate(String(rawDob));
        if (!normalizedDob) {
          errors.push({ line, reason: `invalid birth date: ${String(rawDob).trim()}` });
          continue;
        }
        birthDate = normalizedDob;
      }

      if (seenNIS.has(nis)) {
        errors.push({ line, reason: `duplicate NIS: ${nis}` });
        continue;
      }
      seenNIS.add(nis);

      const entry: ImportRow = { no, nis, name };
      if (birthDate !== undefined) {
        entry.birthDate = birthDate;
      }
      validRows.push(entry);
    }
  } else {
    return Response.json(
      { error: 'either rows array or tsv string is required', code: 'INVALID_PAYLOAD' },
      { status: 422 },
    );
  }

  let created = 0;
  let updated = 0;
  let skipped = errors.length;

  for (let i = 0; i < validRows.length; i++) {
    const row = validRows[i];
    try {
      // 1. Lookup existing student, enrollment, and attendance conflict BEFORE any mutation
      const [existingStudent] = await db
        .select()
        .from(students)
        .where(eq(students.nis, row.nis))
        .limit(1);

      const [existingEnrollment] = existingStudent
        ? await db
            .select()
            .from(enrollments)
            .where(
              and(
                eq(enrollments.classroom_id, classroomId),
                eq(enrollments.student_id, existingStudent.id),
              ),
            )
            .limit(1)
        : [undefined];

      // Check if attendance_number is taken by someone else BEFORE creating/updating student
      const [attendanceTaken] = await db
        .select()
        .from(enrollments)
        .where(
          and(
            eq(enrollments.classroom_id, classroomId),
            eq(enrollments.attendance_number, row.no),
          ),
        )
        .limit(1);

      if (
        (existingEnrollment && attendanceTaken && attendanceTaken.id !== existingEnrollment.id) ||
        (!existingEnrollment && attendanceTaken)
      ) {
        skipped++;
        errors.push({
          line: i + 1,
          reason: `attendance number ${row.no} already taken in classroom`,
        });
        continue;
      }

      // 2. Match or upsert student (NEVER wipe existing birth_date when omitted;
      //    for non-admin teachers, only update an existing student if already enrolled
      //    in an active classroom owned by this teacher)
      let studentId: number;
      if (existingStudent) {
        studentId = existingStudent.id;
        let canUpdateStudent = locals.user?.role === 'ADMIN' || Boolean(existingEnrollment);
        if (!canUpdateStudent && locals.user) {
          const [ownedActive] = await db
            .select({ id: enrollments.id })
            .from(enrollments)
            .innerJoin(classrooms, eq(enrollments.classroom_id, classrooms.id))
            .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
            .where(
              and(
                eq(enrollments.student_id, existingStudent.id),
                eq(classrooms.teacher_id, locals.user.id),
                eq(semesters.is_active, true),
              ),
            )
            .limit(1);
          canUpdateStudent = Boolean(ownedActive);
        }

        if (canUpdateStudent) {
          const updates: Partial<{ name: string; birth_date: string }> = {};
          if (existingStudent.name !== row.name) {
            updates.name = row.name;
          }
          if (row.birthDate !== undefined && existingStudent.birth_date !== row.birthDate) {
            updates.birth_date = row.birthDate;
          }
          if (Object.keys(updates).length > 0) {
            await db
              .update(students)
              .set(updates)
              .where(eq(students.id, studentId));
          }
        }
      } else {
        const [newStudent] = await db
          .insert(students)
          .values({
            nis: row.nis,
            name: row.name,
            ...(row.birthDate !== undefined ? { birth_date: row.birthDate } : {}),
          })
          .returning();
        studentId = newStudent.id;
      }

      // 3. Create or update enrollment in this classroom
      if (existingEnrollment) {
        if (existingEnrollment.attendance_number !== row.no) {
          await db
            .update(enrollments)
            .set({ attendance_number: row.no })
            .where(eq(enrollments.id, existingEnrollment.id));
        }
        updated++;
      } else {
        await db.insert(enrollments).values({
          classroom_id: classroomId,
          student_id: studentId,
          attendance_number: row.no,
        });
        created++;
      }
    } catch (e: any) {
      skipped++;
      errors.push({
        line: i + 1,
        reason: `DB error: ${e?.message ?? 'unknown'}`,
      });
    }
  }

  return Response.json({
    created,
    updated,
    skipped,
    errors,
  });
};
