import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { enrollments } from '../../../db/schema';
import { checkEnrollmentActive, requireClassroomAccess } from '../../../lib/guards';

export const DELETE: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json(
      { error: 'invalid id', code: 'INVALID_ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  // Check enrollment exists and semester is active
  const guard = await checkEnrollmentActive(db, id);
  if (guard.notFound) {
    return Response.json(
      { error: 'enrollment not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, guard.enrollment!.classroom_id);
  if (accessDenied) return accessDenied;

  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  await db
    .delete(enrollments)
    .where(eq(enrollments.id, id));

  return Response.json({ success: true });
};
