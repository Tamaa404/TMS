import type { APIRoute } from 'astro';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, semesters } from '../../../db/schema';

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
  const semesterIdParam = url.searchParams.get('semester_id');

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

  const baseQuery = db.select().from(classrooms);
  const rows =
    conditions.length === 0
      ? await baseQuery.orderBy(asc(classrooms.name))
      : conditions.length === 1
        ? await baseQuery.where(conditions[0]).orderBy(asc(classrooms.name))
        : await baseQuery.where(and(...conditions)).orderBy(asc(classrooms.name));

  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 422 });
  }

  const data = body as Record<string, unknown>;
  const name = String(data?.name ?? '').trim();
  const subject = String(data?.subject ?? '').trim();
  const semesterIdRaw = data?.semester_id;
  const semesterId = Number(semesterIdRaw);
  const gradeLevel =
    data?.grade_level !== undefined ? Number(data.grade_level) : 8;

  if (!name || name.length > 100) {
    return Response.json({ error: 'name must be 1–100 characters' }, { status: 422 });
  }
  if (!subject) {
    return Response.json({ error: 'subject is required' }, { status: 422 });
  }
  if (!semesterIdRaw || !Number.isInteger(semesterId) || semesterId <= 0) {
    return Response.json({ error: 'semester_id is required' }, { status: 422 });
  }
  if (!Number.isInteger(gradeLevel) || gradeLevel <= 0) {
    return Response.json({ error: 'grade_level must be a positive integer' }, { status: 422 });
  }

  const requestedTeacherId =
    locals.user.role === 'ADMIN' &&
    typeof data?.teacher_id === 'string' &&
    data.teacher_id.trim().length > 0
      ? data.teacher_id.trim()
      : locals.user.id;

  // Verify the referenced semester exists
  const [sem] = await db
    .select()
    .from(semesters)
    .where(eq(semesters.id, semesterId))
    .limit(1);

  if (!sem) {
    return Response.json({ error: 'semester not found' }, { status: 422 });
  }

  try {
    const [row] = await db
      .insert(classrooms)
      .values({
        name,
        subject,
        semester_id: semesterId,
        teacher_id: requestedTeacherId,
        grade_level: gradeLevel,
      })
      .returning();
    return Response.json(row, { status: 201 });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'classroom already exists for this semester' },
        { status: 409 },
      );
    }
    throw e;
  }
};
