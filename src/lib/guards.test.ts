import { describe, test, expect } from 'vitest';
import { isPublicRoute } from './publicRoutes';
import { requireAdmin } from './guards';

describe('Public Route Matching (Privacy Hardening)', () => {
  test('allows expected public routes', () => {
    expect(isPublicRoute('/login')).toBe(true);
    expect(isPublicRoute('/api/auth/login')).toBe(true);
    expect(isPublicRoute('/api/auth/logout')).toBe(true);
    expect(isPublicRoute('/view')).toBe(true);
    expect(isPublicRoute('/quiz')).toBe(true);
    expect(isPublicRoute('/quiz/abc123')).toBe(true);
    expect(isPublicRoute('/api/public/scores')).toBe(true);
    expect(isPublicRoute('/api/public/quiz/abc123')).toBe(true);
  });

  test('rejects matrix API and /view/[id] from public routes', () => {
    expect(isPublicRoute('/api/classrooms/1/matrix')).toBe(false);
    expect(isPublicRoute('/api/classrooms/42/matrix')).toBe(false);
    expect(isPublicRoute('/view/1')).toBe(false);
    expect(isPublicRoute('/view/12')).toBe(false);
    expect(isPublicRoute('/api/auth/change-password')).toBe(false);
    expect(isPublicRoute('/settings/password')).toBe(false);
    expect(isPublicRoute('/')).toBe(false);
    expect(isPublicRoute('/api/classrooms')).toBe(false);
  });
});

describe('requireAdmin guard', () => {
  test('returns 401 when user is missing', async () => {
    const res = requireAdmin({});
    expect(res).not.toBeNull();
    expect(res!.status).toBe(401);
  });

  test('returns 403 when user is inactive', async () => {
    const res = requireAdmin({
      user: {
        id: 'u1',
        username: 'admin',
        displayName: 'Admin',
        role: 'ADMIN',
        isActive: false,
        mustChangePassword: false,
      },
    });
    expect(res).not.toBeNull();
    expect(res!.status).toBe(403);
  });

  test('returns 403 when user is TEACHER', async () => {
    const res = requireAdmin({
      user: {
        id: 'u2',
        username: 'nanditha',
        displayName: 'Nanditha',
        role: 'TEACHER',
        isActive: true,
        mustChangePassword: false,
      },
    });
    expect(res).not.toBeNull();
    expect(res!.status).toBe(403);
  });

  test('returns null when user is active ADMIN', () => {
    const res = requireAdmin({
      user: {
        id: 'u1',
        username: 'admin',
        displayName: 'Admin',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
    });
    expect(res).toBeNull();
  });
});
