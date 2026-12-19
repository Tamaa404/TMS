import type { APIRoute } from 'astro';
import { createDb } from '../../../../db/client';
import { semesters } from '../../../../db/schema';
import { eq } from 'drizzle-orm';
import { requireAdmin } from '../../../../lib/guards';

export const PATCH: APIRoute = async ({ locals, params }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id' }, { status: 400 });
  }

  const d1 = locals.runtime?.env?.TMS_DB;
  if (!d1) {
    return Response.json({ error: 'Database binding not found' }, { status: 500 });
  }

  const db = createDb(d1);

  const [existing] = await db
    .select({ id: semesters.id })
    .from(semesters)
    .where(eq(semesters.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'Semester not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  // Global exclusivity: deactivate all semesters then activate target via atomic D1 batch
  await db.batch([
    db.update(semesters).set({ is_active: false }),
    db.update(semesters).set({ is_active: true }).where(eq(semesters.id, id)),
  ]);

  return Response.json({ success: true });
};
