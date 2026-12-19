import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { schedules } from '../../../db/schema';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';

export const DELETE: APIRoute = async ({ locals, params }) => {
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

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid schedule ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select()
    .from(schedules)
    .where(eq(schedules.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Schedule not found' },
      { status: 404 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, existing.classroom_id);
  if (accessDenied) return accessDenied;

  const guard = await checkClassroomActive(db, existing.classroom_id);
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

  await db.delete(schedules).where(eq(schedules.id, id));
  return Response.json({ success: true });
};
