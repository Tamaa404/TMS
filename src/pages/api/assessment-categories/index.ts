import type { APIRoute } from 'astro';
import { asc } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { assessmentCategories } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const rows = await db
    .select()
    .from(assessmentCategories)
    .orderBy(asc(assessmentCategories.name));

  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const name = String(body?.name ?? '').trim();
  const weight = Number(body?.weight);

  if (!name || name.length > 100) {
    return Response.json(
      { error: 'name must be 1–100 characters', code: 'INVALID_NAME' },
      { status: 422 },
    );
  }

  if (typeof body?.weight !== 'number' || isNaN(weight) || weight < 0.01 || weight > 100.0) {
    return Response.json(
      { error: 'weight must be a number between 0.01 and 100.00', code: 'INVALID_WEIGHT' },
      { status: 422 },
    );
  }

  try {
    const [row] = await db
      .insert(assessmentCategories)
      .values({ name, weight })
      .returning();

    return Response.json(row, { status: 201 });
  } catch (e: any) {
    const msg = String(e?.message ?? '');
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'Assessment category name already exists', code: 'DUPLICATE_NAME' },
        { status: 409 },
      );
    }
    throw e;
  }
};
