import type { APIRoute } from 'astro';
import { and, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, enrollments, semesters, students } from '../../../db/schema';
import { parseBirthDate } from '../../../lib/tsv';

export const PATCH: APIRoute = async ({ locals, params, request }) => {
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

  const studentId = Number(params.id);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid student ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [existingStudent] = await db
    .select()
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1);

  if (!existingStudent) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Student not found' },
      { status: 404 },
    );
  }

  // Non-admins must own at least one active-semester classroom where this student is enrolled
  if (locals.user.role !== 'ADMIN') {
    const owned = await db
      .select({ id: enrollments.id })
      .from(enrollments)
      .innerJoin(classrooms, eq(enrollments.classroom_id, classrooms.id))
      .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
      .where(
        and(
          eq(enrollments.student_id, studentId),
          eq(classrooms.teacher_id, locals.user.id),
          eq(semesters.is_active, true),
        ),
      )
      .limit(1);

    if (owned.length === 0) {
      return Response.json(
        { error: 'FORBIDDEN', message: 'You do not have access to this student' },
        { status: 403 },
      );
    }
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  const updates: { name?: string; birth_date?: string | null } = {};

  if ('name' in body) {
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 100) {
      return Response.json(
        { error: 'INVALID_NAME', code: 'INVALID_NAME', message: 'Name must be 1–100 characters' },
        { status: 422 },
      );
    }
    updates.name = name;
  }

  if ('birthDate' in body || 'birth_date' in body) {
    const rawDob = 'birthDate' in body ? body.birthDate : body.birth_date;
    if (rawDob === null || String(rawDob ?? '').trim() === '') {
      updates.birth_date = null;
    } else {
      const normalized = parseBirthDate(String(rawDob));
      if (!normalized) {
        return Response.json(
          {
            error: 'INVALID_BIRTH_DATE',
            code: 'INVALID_BIRTH_DATE',
            message: 'Invalid birth date format or calendar date (use DDMMYYYY, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD)',
          },
          { status: 422 },
        );
      }
      updates.birth_date = normalized;
    }
  }

  if (Object.keys(updates).length === 0) {
    return Response.json(
      { error: 'EMPTY_UPDATE', message: 'No fields to update' },
      { status: 422 },
    );
  }

  const [updated] = await db
    .update(students)
    .set(updates)
    .where(eq(students.id, studentId))
    .returning();

  return Response.json(updated);
};
