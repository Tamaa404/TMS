import type { APIRoute } from 'astro';
import { asc } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { academicYears } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const rows = await db
    .select()
    .from(academicYears)
    .orderBy(asc(academicYears.name));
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

  const name = String((body as Record<string, unknown>)?.name ?? '').trim();

  if (!name || name.length > 20) {
    return Response.json(
      { error: 'name must be 1–20 characters' },
      { status: 422 },
    );
  }

  try {
    const [row] = await db
      .insert(academicYears)
      .values({ name, is_active: false })
      .returning();
    return Response.json(row, { status: 201 });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('UNIQUE')) {
      return Response.json({ error: 'name already exists' }, { status: 409 });
    }
    throw e;
  }
};
