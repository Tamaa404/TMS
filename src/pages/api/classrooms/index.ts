import type { APIRoute } from 'astro';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, semesters, users } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';
import { isValidGradeLevel } from '../../../lib/tp';

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user) {
    return Response.json(
      { error: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }
  if (!locals.user.isActive) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Account is inactive' },
      { status: 403 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const semesterIdParam =
    url.searchParams.get('semesterId') ?? url.searchParams.get('semester_id');

  const conditions = [];
  if (locals.user.role !== 'ADMIN') {
    conditions.push(eq(classrooms.teacher_id, locals.user.id));
  }

  if (semesterIdParam) {
    const semesterId = Number(semesterIdParam);
    if (!Number.isInteger(semesterId) || semesterId <= 0) {
      return Response.json({ error: 'semester_id must be a positive integer' }, { status: 422 });
    }
    conditions.push(eq(classrooms.semester_id, semesterId));
  }

  const baseQuery = db
    .select({
      id: classrooms.id,
      semester_id: classrooms.semester_id,
      name: classrooms.name,
      subject: classrooms.subject,
      teacher_id: classrooms.teacher_id,
      grade_level: classrooms.grade_level,
      teacher_name: users.display_name,
      teacher_username: users.username,
    })
    .from(classrooms)
    .leftJoin(users, eq(classrooms.teacher_id, users.id));

  const rows =
    conditions.length === 0
      ? await baseQuery.orderBy(asc(classrooms.grade_level), asc(classrooms.name))
      : conditions.length === 1
        ? await baseQuery
            .where(conditions[0])
            .orderBy(asc(classrooms.grade_level), asc(classrooms.name))
        : await baseQuery
            .where(and(...conditions))
            .orderBy(asc(classrooms.grade_level), asc(classrooms.name));

  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 422 });
  }

  const data = body as Record<string, unknown>;
  const name = String(data?.name ?? '').trim();
  const subjectRaw = data?.subject !== undefined ? String(data.subject).trim() : '';
  const subject = subjectRaw || 'Informatika';
  const semesterIdRaw = data?.semesterId ?? data?.semester_id;
  const semesterId = Number(semesterIdRaw);
  const gradeLevelRaw =
    data?.gradeLevel !== undefined ? data.gradeLevel : data?.grade_level;
  const gradeLevel = gradeLevelRaw !== undefined ? Number(gradeLevelRaw) : 8;

  if (!name || name.length > 100) {
    return Response.json({ error: 'name must be 1–100 characters' }, { status: 422 });
  }
  if (!semesterIdRaw || !Number.isInteger(semesterId) || semesterId <= 0) {
    return Response.json({ error: 'semester_id is required' }, { status: 422 });
  }
  if (!isValidGradeLevel(gradeLevel)) {
    return Response.json({ error: 'gradeLevel must be 7, 8, or 9' }, { status: 422 });
  }

  // Verify the referenced semester exists and is active
  const [sem] = await db
    .select()
    .from(semesters)
    .where(eq(semesters.id, semesterId))
    .limit(1);

  if (!sem) {
    return Response.json({ error: 'semester not found' }, { status: 422 });
  }
  if (!sem.is_active) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  // Resolve and validate teacherId
  const hasTeacherKey = 'teacherId' in data || 'teacher_id' in data;
  const teacherIdRaw = 'teacherId' in data ? data.teacherId : data.teacher_id;
  let teacherId: string | null = locals.user!.id;

  if (hasTeacherKey) {
    if (teacherIdRaw === null || String(teacherIdRaw ?? '').trim() === '') {
      teacherId = null;
    } else {
      const candidate = String(teacherIdRaw).trim();
      const [teacher] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, candidate))
        .limit(1);
      if (!teacher) {
        return Response.json(
          { error: 'INVALID_TEACHER', message: 'Assigned teacher not found' },
          { status: 422 },
        );
      }
      teacherId = teacher.id;
    }
  }

  try {
    const [row] = await db
      .insert(classrooms)
      .values({
        name,
        subject,
        semester_id: semesterId,
        teacher_id: teacherId,
        grade_level: gradeLevel,
      })
      .returning();
    return Response.json(row, { status: 201 });
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'classroom already exists for this semester' },
        { status: 409 },
      );
    }
    throw e;
  }
};
