import type { APIRoute } from 'astro';
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, semesters } from '../../../db/schema';

export const GET: APIRoute = async ({ locals, url }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const semesterIdParam = url.searchParams.get('semester_id');

  const query = db.select().from(classrooms).orderBy(asc(classrooms.name));

  if (semesterIdParam) {
    const semesterId = Number(semesterIdParam);
    if (!Number.isInteger(semesterId) || semesterId <= 0) {
      return Response.json({ error: 'semester_id must be a positive integer' }, { status: 422 });
    }
    const rows = await query.where(eq(classrooms.semester_id, semesterId));
    return Response.json(rows);
  }

  const rows = await query;
  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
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

  if (!name || name.length > 100) {
    return Response.json({ error: 'name must be 1–100 characters' }, { status: 422 });
  }
  if (!subject) {
    return Response.json({ error: 'subject is required' }, { status: 422 });
  }
  if (!semesterIdRaw || !Number.isInteger(semesterId) || semesterId <= 0) {
    return Response.json({ error: 'semester_id is required' }, { status: 422 });
  }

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
      .values({ name, subject, semester_id: semesterId })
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
