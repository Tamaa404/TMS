import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, users } from '../../../db/schema';
import {
  checkClassroomActive,
  requireAdmin,
  requireClassroomAccess,
} from '../../../lib/guards';
import { isValidGradeLevel } from '../../../lib/tp';

export const GET: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid classroom ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const accessDenied = await requireClassroomAccess(locals, db, id);
  if (accessDenied) return accessDenied;

  const [row] = await db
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
    .leftJoin(users, eq(classrooms.teacher_id, users.id))
    .where(eq(classrooms.id, id))
    .limit(1);

  if (!row) {
    return Response.json({ error: 'NOT_FOUND', message: 'Classroom not found' }, { status: 404 });
  }

  return Response.json(row);
};

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid classroom ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const guard = await checkClassroomActive(db, id);
  if (guard.notFound) {
    return Response.json({ error: 'NOT_FOUND', message: 'Classroom not found' }, { status: 404 });
  }
  if (guard.archived) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 422 });
  }

  const updates: {
    name?: string;
    subject?: string;
    grade_level?: number;
    teacher_id?: string | null;
  } = {};

  if ('name' in body) {
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 100) {
      return Response.json({ error: 'name must be 1–100 characters' }, { status: 422 });
    }
    updates.name = name;
  }

  if ('subject' in body) {
    const subject = String(body.subject ?? '').trim();
    if (!subject) {
      return Response.json({ error: 'subject must not be empty' }, { status: 422 });
    }
    updates.subject = subject;
  }

  if ('gradeLevel' in body || 'grade_level' in body) {
    const gradeRaw = 'gradeLevel' in body ? body.gradeLevel : body.grade_level;
    const gradeLevel = Number(gradeRaw);
    if (!isValidGradeLevel(gradeLevel)) {
      return Response.json({ error: 'gradeLevel must be 7, 8, or 9' }, { status: 422 });
    }
    updates.grade_level = gradeLevel;
  }

  if ('teacherId' in body || 'teacher_id' in body) {
    const teacherRaw = 'teacherId' in body ? body.teacherId : body.teacher_id;
    if (teacherRaw === null || String(teacherRaw ?? '').trim() === '') {
      updates.teacher_id = null;
    } else {
      const candidate = String(teacherRaw).trim();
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
      updates.teacher_id = teacher.id;
    }
  }

  if (Object.keys(updates).length === 0) {
    return Response.json({ error: 'No fields to update' }, { status: 422 });
  }

  try {
    const [updated] = await db
      .update(classrooms)
      .set(updates)
      .where(eq(classrooms.id, id))
      .returning();

    return Response.json(updated);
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
