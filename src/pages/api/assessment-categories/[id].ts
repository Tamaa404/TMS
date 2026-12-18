import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { assessmentCategories, assessments } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select()
    .from(assessmentCategories)
    .where(eq(assessmentCategories.id, id))
    .limit(1);

  if (!row) {
    return Response.json({ error: 'Assessment category not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  return Response.json(row);
};

export const PUT: APIRoute = async ({ locals, params, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const [existing] = await db
    .select()
    .from(assessmentCategories)
    .where(eq(assessmentCategories.id, id))
    .limit(1);

  if (!existing) {
    return Response.json({ error: 'Assessment category not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  const name = body?.name !== undefined ? String(body.name).trim() : existing.name;
  const weight = body?.weight !== undefined ? Number(body.weight) : existing.weight;

  if (!name || name.length > 100) {
    return Response.json(
      { error: 'name must be 1–100 characters', code: 'INVALID_NAME' },
      { status: 422 },
    );
  }

  if (isNaN(weight) || weight < 0.01 || weight > 100.0) {
    return Response.json(
      { error: 'weight must be a number between 0.01 and 100.00', code: 'INVALID_WEIGHT' },
      { status: 422 },
    );
  }

  try {
    const [updated] = await db
      .update(assessmentCategories)
      .set({ name, weight })
      .where(eq(assessmentCategories.id, id))
      .returning();

    return Response.json(updated);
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

export const DELETE: APIRoute = async ({ locals, params }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [inUse] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.category_id, id))
    .limit(1);

  if (inUse) {
    return Response.json(
      { error: 'Cannot delete category that is currently used by assessments', code: 'IN_USE' },
      { status: 400 },
    );
  }

  await db
    .delete(assessmentCategories)
    .where(eq(assessmentCategories.id, id));

  return Response.json({ success: true });
};

