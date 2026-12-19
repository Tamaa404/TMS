import type { APIRoute } from 'astro';
import { eq, sql } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { users, sessions, classrooms } from '../../../../db/schema';
import { hashPassword, type UserRole } from '../../../../lib/auth';
import { requireAdmin } from '../../../../lib/guards';

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const targetId = params.id?.trim();
  if (!targetId) {
    return Response.json(
      { error: 'INVALID_ID', message: 'User ID is required' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [existing] = await db
    .select({ id: users.id, role: users.role, is_active: users.is_active })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'User not found' },
      { status: 404 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Expected valid JSON body' },
      { status: 400 },
    );
  }

  const hasDisplayName = 'displayName' in body || 'display_name' in body;
  const displayNameRaw = 'displayName' in body ? body.displayName : body.display_name;

  const hasRole = 'role' in body && body.role !== undefined;
  const roleRaw = body.role;

  const hasIsActive = 'isActive' in body || 'is_active' in body;
  const isActiveRaw = 'isActive' in body ? body.isActive : body.is_active;

  const hasNewPassword =
    ('newPassword' in body && body.newPassword !== undefined && body.newPassword !== '') ||
    ('new_password' in body && body.new_password !== undefined && body.new_password !== '');
  const newPasswordRaw = 'newPassword' in body ? body.newPassword : body.new_password;

  // Validate fields
  const updates: {
    display_name?: string;
    role?: UserRole;
    is_active?: boolean;
    password_hash?: string;
    salt?: string;
    must_change_password?: boolean;
  } = {};

  if (hasDisplayName) {
    const dn = typeof displayNameRaw === 'string' ? displayNameRaw.trim() : '';
    if (!dn || dn.length > 100) {
      return Response.json(
        { error: 'INVALID_INPUT', message: 'Display name must be 1–100 characters' },
        { status: 400 },
      );
    }
    updates.display_name = dn;
  }

  if (hasRole) {
    if (roleRaw !== 'ADMIN' && roleRaw !== 'TEACHER') {
      return Response.json(
        { error: 'INVALID_INPUT', message: 'Role must be ADMIN or TEACHER' },
        { status: 400 },
      );
    }
    updates.role = roleRaw;
  }

  if (hasIsActive) {
    if (typeof isActiveRaw !== 'boolean') {
      return Response.json(
        { error: 'INVALID_INPUT', message: 'isActive must be a boolean' },
        { status: 400 },
      );
    }
    updates.is_active = isActiveRaw;
  }

  // Self-modification guardrail: block self-deactivation and self-demotion
  if (targetId === locals.user!.id) {
    if (updates.is_active === false || (updates.role !== undefined && updates.role !== 'ADMIN')) {
      return Response.json(
        {
          error: 'CANNOT_MODIFY_SELF',
          code: 'CANNOT_MODIFY_SELF',
          message: 'Cannot deactivate or demote your own account',
        },
        { status: 400 },
      );
    }
  }

  if (hasNewPassword) {
    if (typeof newPasswordRaw !== 'string' || newPasswordRaw.length < 8) {
      return Response.json(
        { error: 'WEAK_PASSWORD', message: 'New password must be at least 8 characters' },
        { status: 400 },
      );
    }
    const { hash, salt } = await hashPassword(newPasswordRaw);
    updates.password_hash = hash;
    updates.salt = salt;
    updates.must_change_password = true;
  }

  if (Object.keys(updates).length === 0) {
    return Response.json(
      { error: 'EMPTY_UPDATE', message: 'No fields to update' },
      { status: 400 },
    );
  }

  await db.update(users).set(updates).where(eq(users.id, targetId));

  // Immediately revoke all active sessions on password reset or deactivation
  if (hasNewPassword || updates.is_active === false) {
    await db.delete(sessions).where(eq(sessions.user_id, targetId));
  }

  const [updated] = await db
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
    .where(eq(users.id, targetId))
    .limit(1);

  const [cnt] = await db
    .select({ count: sql<number>`count(*)` })
    .from(classrooms)
    .where(eq(classrooms.teacher_id, targetId));

  return Response.json({
    id: updated.id,
    username: updated.username,
    displayName: updated.displayName ?? null,
    role: updated.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
    isActive: Boolean(updated.isActive),
    mustChangePassword: Boolean(updated.mustChangePassword),
    createdAt: updated.createdAt,
    classroomCount: cnt?.count ?? 0,
  });
};
