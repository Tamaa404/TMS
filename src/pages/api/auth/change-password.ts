import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { users } from '../../../db/schema';
import { hashPassword, verifyPassword } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.user) {
    return Response.json(
      { error: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }

  const d1 = locals.runtime?.env?.TMS_DB;
  if (!d1) {
    return Response.json(
      { error: 'DATABASE_UNAVAILABLE', message: 'Database binding not found' },
      { status: 500 },
    );
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'INVALID_PAYLOAD', message: 'Expected JSON body' },
      { status: 400 },
    );
  }

  const currentPassword =
    typeof body?.currentPassword === 'string'
      ? body.currentPassword
      : typeof body?.current_password === 'string'
        ? body.current_password
        : '';
  const newPassword =
    typeof body?.newPassword === 'string'
      ? body.newPassword
      : typeof body?.new_password === 'string'
        ? body.new_password
        : '';

  if (!currentPassword || !newPassword) {
    return Response.json(
      { error: 'MISSING_FIELDS', message: 'Current password and new password are required' },
      { status: 400 },
    );
  }

  if (newPassword.length < 8) {
    return Response.json(
      { error: 'WEAK_PASSWORD', message: 'New password must be at least 8 characters' },
      { status: 400 },
    );
  }

  const db = createDb(d1);
  const user = await db
    .select()
    .from(users)
    .where(eq(users.id, locals.user.id))
    .get();

  if (!user || !user.is_active) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Account is inactive or unavailable' },
      { status: 403 },
    );
  }

  const validCurrent = await verifyPassword(currentPassword, user.password_hash, user.salt);
  if (!validCurrent) {
    return Response.json(
      { error: 'INVALID_CURRENT_PASSWORD', message: 'Current password is incorrect' },
      { status: 400 },
    );
  }

  const { hash, salt } = await hashPassword(newPassword);
  await db
    .update(users)
    .set({
      password_hash: hash,
      salt,
      must_change_password: false,
    })
    .where(eq(users.id, user.id));

  return Response.json({
    success: true,
    message: 'Password updated successfully',
  });
};
