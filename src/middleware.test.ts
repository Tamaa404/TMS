import { describe, expect, test, vi, beforeEach } from 'vitest';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: unknown) => fn,
}));

const mockValidateSession = vi.fn();
vi.mock('./lib/auth', () => ({
  validateSession: (...args: unknown[]) => mockValidateSession(...args),
  SESSION_COOKIE_NAME: 'session',
}));

vi.mock('./db/client', () => ({
  createDb: () => ({}),
}));

import { onRequest } from './middleware';

function makeContext(pathname: string) {
  const redirect = vi.fn((location: string) => new Response(null, { status: 302, headers: { Location: location } }));
  const context = {
    request: new Request(`http://localhost${pathname}`),
    cookies: {
      get: (name: string) => (name === 'session' ? { value: 'tok-123' } : undefined),
    },
    locals: {
      runtime: { env: { TMS_DB: {} } },
    } as Record<string, any>,
    redirect,
  };
  return { context, redirect };
}

describe('middleware mustChangePassword enforcement', () => {
  beforeEach(() => {
    mockValidateSession.mockReset();
  });

  test('allows only password settings, change-password, and logout when mustChangePassword is true', async () => {
    mockValidateSession.mockResolvedValue({
      user: {
        id: 'u1',
        username: 'guru',
        displayName: 'Guru',
        role: 'TEACHER',
        isActive: true,
        mustChangePassword: true,
      },
    });

    for (const allowedPath of [
      '/settings/password',
      '/settings/password/',
      '/api/auth/change-password',
      '/api/auth/logout',
    ]) {
      const { context } = makeContext(allowedPath);
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(200);
    }
  });

  test('returns 403 PASSWORD_CHANGE_REQUIRED for other /api/* routes when mustChangePassword is true', async () => {
    mockValidateSession.mockResolvedValue({
      user: {
        id: 'u1',
        username: 'guru',
        displayName: 'Guru',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: true,
      },
    });

    for (const apiPath of ['/api/classrooms', '/api/admin/users', '/api/students']) {
      const { context } = makeContext(apiPath);
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toBe('PASSWORD_CHANGE_REQUIRED');
      expect(data.code).toBe('PASSWORD_CHANGE_REQUIRED');
    }
  });

  test('redirects other page requests to /settings/password when mustChangePassword is true', async () => {
    mockValidateSession.mockResolvedValue({
      user: {
        id: 'u1',
        username: 'guru',
        displayName: 'Guru',
        role: 'TEACHER',
        isActive: true,
        mustChangePassword: true,
      },
    });

    for (const pagePath of ['/', '/classrooms/1', '/admin', '/login']) {
      const { context, redirect } = makeContext(pagePath);
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);
      expect(next).not.toHaveBeenCalled();
      expect(redirect).toHaveBeenCalledWith('/settings/password');
      expect(res.status).toBe(302);
      expect(res.headers.get('Location')).toBe('/settings/password');
    }
  });

  test('permits normal access when mustChangePassword is false', async () => {
    mockValidateSession.mockResolvedValue({
      user: {
        id: 'u1',
        username: 'guru',
        displayName: 'Guru',
        role: 'TEACHER',
        isActive: true,
        mustChangePassword: false,
      },
    });

    for (const path of ['/', '/api/classrooms']) {
      const { context } = makeContext(path);
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(200);
    }
  });
});
