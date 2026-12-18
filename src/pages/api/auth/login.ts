import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { users } from '../../../db/schema';
import {
  verifyPassword,
  createSession,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from '../../../lib/auth';

export const POST: APIRoute = async ({ request, locals, cookies }) => {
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

  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!username || !password) {
    return Response.json(
      { error: 'MISSING_FIELDS', message: 'Username and password are required' },
      { status: 400 },
    );
  }

  const db = createDb(d1);
  const user = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .get();

  if (!user) {
    return Response.json(
      { error: 'INVALID_CREDENTIALS', message: 'Invalid username or password' },
      { status: 401 },
    );
  }

  const isValidPassword = await verifyPassword(password, user.password_hash, user.salt);
  if (!isValidPassword) {
    return Response.json(
      { error: 'INVALID_CREDENTIALS', message: 'Invalid username or password' },
      { status: 401 },
    );
  }

  if (!user.is_active) {
    return Response.json(
      { error: 'ACCOUNT_INACTIVE', message: 'Account is inactive' },
      { status: 403 },
    );
  }

  const sessionId = await createSession(user.id, db);

  cookies.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return Response.json({
    success: true,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name ?? null,
      role: user.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
      isActive: Boolean(user.is_active),
      mustChangePassword: Boolean(user.must_change_password),
    },
  });
};
