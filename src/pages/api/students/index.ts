import type { APIRoute } from 'astro';
import { eq, asc, and } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { students, enrollments } from '../../../db/schema';
import { checkClassroomActive, requireAdmin, requireClassroomAccess } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals, url }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const classroomIdParam = url.searchParams.get('classroom_id');

  if (classroomIdParam) {
    const cid = Number(classroomIdParam);
    if (!Number.isInteger(cid) || cid <= 0) {
      return Response.json(
        { error: 'classroom_id must be a positive integer', code: 'INVALID_INPUT' },
        { status: 422 },
      );
    }

    const accessDenied = await requireClassroomAccess(locals, db, cid);
    if (accessDenied) return accessDenied;
    // Join enrollments to get students in this classroom, ordered by attendance_number
    const rows = await db
      .select({
        id: students.id,
        nis: students.nis,
        name: students.name,
        birth_date: students.birth_date,
        attendance_number: enrollments.attendance_number,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.student_id, students.id))
      .where(eq(enrollments.classroom_id, cid))
      .orderBy(asc(enrollments.attendance_number));
    return Response.json(rows, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const denied = requireAdmin(locals);
  if (denied) return denied;

  const rows = await db.select().from(students).orderBy(asc(students.name));
  return Response.json(rows, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
};

export const POST: APIRoute = async ({ locals, request }) => {
  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const nis = String(body?.nis ?? '').trim();
  const name = String(body?.name ?? '').trim();
  const classroomIdRaw = body?.classroom_id;
  const attendanceNumberRaw = body?.attendance_number;

  // Standalone upsert (when classroom_id and attendance_number are omitted) requires ADMIN
  if (classroomIdRaw === undefined && attendanceNumberRaw === undefined) {
    const denied = requireAdmin(locals);
    if (denied) return denied;
  }

  if (!nis || nis.length > 20) {
    return Response.json(
      { error: 'nis must be 1–20 characters', code: 'INVALID_NIS' },
      { status: 422 },
    );
  }
  if (!name || name.length > 100) {
    return Response.json(
      { error: 'name must be 1–100 characters', code: 'INVALID_NAME' },
      { status: 422 },
    );
  }

  // If enrolling into a classroom
  if (classroomIdRaw !== undefined || attendanceNumberRaw !== undefined) {
    const classroomId = Number(classroomIdRaw);
    const attendanceNumber = Number(attendanceNumberRaw);

    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return Response.json(
        { error: 'classroom_id must be a positive integer', code: 'INVALID_CLASSROOM_ID' },
        { status: 422 },
      );
    }
    if (!Number.isInteger(attendanceNumber) || attendanceNumber < 1 || attendanceNumber > 99) {
      return Response.json(
        { error: 'attendance_number must be an integer between 1 and 99', code: 'INVALID_ATTENDANCE_NUMBER' },
        { status: 422 },
      );
    }

    // Check classroom access and active semester guard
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

    // Check if attendance_number is already used in this classroom
    const [existingAttendance] = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.classroom_id, classroomId),
          eq(enrollments.attendance_number, attendanceNumber),
        ),
      )
      .limit(1);

    if (existingAttendance) {
      return Response.json(
        { error: 'Attendance number is already taken in this classroom', code: 'ATTENDANCE_NUMBER_TAKEN' },
        { status: 409 },
      );
    }

    // Match student by NIS
    const [existingStudent] = await db
      .select()
      .from(students)
      .where(eq(students.nis, nis))
      .limit(1);

    let studentRecord = existingStudent;

    if (existingStudent) {
      // Check if already enrolled in this classroom
      const [existingEnrollment] = await db
        .select({ id: enrollments.id })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.classroom_id, classroomId),
            eq(enrollments.student_id, existingStudent.id),
          ),
        )
        .limit(1);

      if (existingEnrollment) {
        return Response.json(
          { error: 'Student is already enrolled in this classroom', code: 'ALREADY_ENROLLED' },
          { status: 409 },
        );
      }
    } else {
      // Create new student
      const [newStudent] = await db
        .insert(students)
        .values({ nis, name })
        .returning();
      studentRecord = newStudent;
    }

    // Create enrollment record
    const [enrollmentRecord] = await db
      .insert(enrollments)
      .values({
        classroom_id: classroomId,
        student_id: studentRecord.id,
        attendance_number: attendanceNumber,
      })
      .returning();

    return Response.json(
      {
        student: studentRecord,
        enrollment: enrollmentRecord,
      },
      { status: 201 },
    );
  }

  // Standalone student upsert
  const [row] = await db
    .insert(students)
    .values({ nis, name })
    .onConflictDoUpdate({ target: students.nis, set: { name } })
    .returning();

  return Response.json(row, { status: 200 });
};
