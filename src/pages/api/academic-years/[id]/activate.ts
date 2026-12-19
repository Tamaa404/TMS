import type { APIRoute } from 'astro';
import { createDb } from '../../../../db/client';
import { academicYears } from '../../../../db/schema';
import { eq, ne } from 'drizzle-orm';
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
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(eq(academicYears.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'Academic year not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  // Use db.batch for atomic execution in Cloudflare D1
  await db.batch([
    db
      .update(academicYears)
      .set({ is_active: false })
      .where(ne(academicYears.id, id)),
    db
      .update(academicYears)
      .set({ is_active: true })
      .where(eq(academicYears.id, id)),
  ]);

  return Response.json({ success: true });
};
