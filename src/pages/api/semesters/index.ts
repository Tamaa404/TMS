import type { APIRoute } from 'astro';
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { semesters, academicYears } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals, url }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const academicYearIdParam = url.searchParams.get('academic_year_id');

  const query = db.select().from(semesters);

  const rows = academicYearIdParam
    ? await query
        .where(eq(semesters.academic_year_id, Number(academicYearIdParam)))
        .orderBy(asc(semesters.term_number))
    : await query.orderBy(asc(semesters.term_number));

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

  const b = body as Record<string, unknown>;
  const name = String(b?.name ?? '').trim();
  const termNumber = Number(b?.term_number);
  const academicYearId = Number(b?.academic_year_id);

  if (!['Ganjil', 'Genap'].includes(name)) {
    return Response.json(
      { error: 'name must be Ganjil or Genap' },
      { status: 422 },
    );
  }

  if (![1, 2].includes(termNumber)) {
    return Response.json(
      { error: 'term_number must be 1 or 2' },
      { status: 422 },
    );
  }

  if (!academicYearId || isNaN(academicYearId)) {
    return Response.json(
      { error: 'academic_year_id is required' },
      { status: 422 },
    );
  }

  // Verify the referenced academic year exists
  const [ay] = await db
    .select()
    .from(academicYears)
    .where(eq(academicYears.id, academicYearId))
    .limit(1);

  if (!ay) {
    return Response.json(
      { error: 'academic year not found' },
      { status: 422 },
    );
  }

  try {
    const [row] = await db
      .insert(semesters)
      .values({
        name,
        term_number: termNumber,
        academic_year_id: academicYearId,
        is_active: false,
      })
      .returning();
    return Response.json(row, { status: 201 });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'semester already exists for this academic year' },
        { status: 409 },
      );
    }
    throw e;
  }
};
