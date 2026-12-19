import type { APIRoute } from 'astro';
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { users, classrooms } from '../../../../db/schema';
import { hashPassword, type UserRole } from '../../../../lib/auth';
import { requireAdmin } from '../../../../lib/guards';

export const GET: APIRoute = async ({ locals }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = createDb(locals.runtime.env.TMS_DB);

  // Select safe columns ONLY — never return password_hash or salt
  const userRows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.display_name,
      role: users.role,
      isActive: users.is_active,
      mustChangePassword: users.must_change_password,
      createdAt: users.created_at,
    })
    .from(users)
    .orderBy(asc(users.created_at), asc(users.username));

  const classroomRows = await db
    .select({ teacher_id: classrooms.teacher_id })
    .from(classrooms);

  const classroomCounts = new Map<string, number>();
  for (const row of classroomRows) {
    if (row.teacher_id) {
      classroomCounts.set(row.teacher_id, (classroomCounts.get(row.teacher_id) ?? 0) + 1);
    }
  }

  const payload = userRows.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName ?? null,
    role: u.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
    isActive: Boolean(u.isActive),
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: u.createdAt,
    classroomCount: classroomCounts.get(u.id) ?? 0,
  }));

  return Response.json(payload);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Expected valid JSON body' },
      { status: 400 },
    );
  }

  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const displayNameRaw =
    typeof body?.displayName === 'string'
      ? body.displayName
      : typeof body?.display_name === 'string'
        ? body.display_name
        : '';
  const displayName = displayNameRaw.trim();
  const password = typeof body?.password === 'string' ? body.password : '';
  const roleRaw = body?.role === undefined ? 'TEACHER' : body.role;
  const mustChangePasswordRaw =
    body?.mustChangePassword !== undefined
      ? body.mustChangePassword
      : body?.must_change_password !== undefined
        ? body.must_change_password
        : true;

  if (!username || username.length > 100 || /\s/.test(username)) {
    return Response.json(
      { error: 'INVALID_INPUT', message: 'Username must be 1–100 characters with no spaces' },
      { status: 400 },
    );
  }
  if (!displayName || displayName.length > 100) {
    return Response.json(
      { error: 'INVALID_INPUT', message: 'Display name must be 1–100 characters' },
      { status: 400 },
    );
  }
  if (password.length < 8) {
    return Response.json(
      { error: 'WEAK_PASSWORD', message: 'Password must be at least 8 characters' },
      { status: 400 },
    );
  }
  if (roleRaw !== 'ADMIN' && roleRaw !== 'TEACHER') {
    return Response.json(
      { error: 'INVALID_INPUT', message: 'Role must be ADMIN or TEACHER' },
      { status: 400 },
    );
  }
  if (typeof mustChangePasswordRaw !== 'boolean') {
    return Response.json(
      { error: 'INVALID_INPUT', message: 'mustChangePassword must be a boolean' },
      { status: 400 },
    );
  }

  const role: UserRole = roleRaw;

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  if (existing.length > 0) {
    return Response.json(
      { error: 'USERNAME_EXISTS', message: 'Username already exists' },
      { status: 409 },
    );
  }

  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID();
  const createdAt = Date.now();

  try {
    await db.insert(users).values({
      id,
      username,
      password_hash: hash,
      salt,
      created_at: createdAt,
      display_name: displayName,
      role,
      is_active: true,
      must_change_password: mustChangePasswordRaw,
    });
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'USERNAME_EXISTS', message: 'Username already exists' },
        { status: 409 },
      );
    }
    throw e;
  }

  return Response.json(
    {
      id,
      username,
      displayName,
      role,
      isActive: true,
      mustChangePassword: mustChangePasswordRaw,
      createdAt,
      classroomCount: 0,
    },
    { status: 201 },
  );
};
