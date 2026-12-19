import { describe, expect, test, vi, beforeEach } from 'vitest';

vi.mock('astro:middleware', () => ({
  defineMiddleware: (fn: unknown) => fn,
}));

const mockValidateSession = vi.fn();
vi.mock('./lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/auth')>();
  return {
    ...actual,
    validateSession: (...args: unknown[]) => mockValidateSession(...args),
    SESSION_COOKIE_NAME: 'session',
  };
});

const mockAdminGet = vi.fn();
vi.mock('./db/client', () => ({
  createDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              get: () => mockAdminGet(),
            }),
          }),
        }),
      }),
    }),
  }),
}));

import { onRequest } from './middleware';

interface MakeContextOptions {
  headers?: Record<string, string>;
  sessionCookie?: string | null;
  env?: Record<string, unknown>;
}

function makeContext(pathname: string, options: MakeContextOptions = {}) {
  const { headers, sessionCookie = 'tok-123', env = {} } = options;
  const redirect = vi.fn((location: string) => new Response(null, { status: 302, headers: { Location: location } }));
  const context = {
    request: new Request(`http://localhost${pathname}`, { headers }),
    cookies: {
      get: (name: string) =>
        name === 'session' && sessionCookie !== null ? { value: sessionCookie } : undefined,
    },
    locals: {
      runtime: { env: { TMS_DB: {}, ...env } },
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

describe('middleware Bearer API key authentication', () => {
  beforeEach(() => {
    mockValidateSession.mockReset();
    mockAdminGet.mockReset();
  });

  test('valid Bearer token on /api/classrooms and /api/admin/users attaches active ADMIN with mustChangePassword false', async () => {
    mockAdminGet.mockResolvedValue({
      id: 'admin-1',
      username: 'admin',
      display_name: 'Admin MGMP',
      role: 'ADMIN',
      is_active: true,
      must_change_password: true,
    });

    for (const path of ['/api/classrooms', '/api/admin/users']) {
      const { context } = makeContext(path, {
        sessionCookie: null,
        headers: { Authorization: 'Bearer secret-api-key' },
        env: { TMS_API_KEY: '  secret-api-key  ' },
      });
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(200);
      expect(next).toHaveBeenCalledTimes(1);
      expect(context.locals.user).toEqual({
        id: 'admin-1',
        username: 'admin',
        displayName: 'Admin MGMP',
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      });
    }
  });

  test('valid Bearer token returns 401 when no active admin exists in D1', async () => {
    mockAdminGet.mockResolvedValue(undefined);

    const { context } = makeContext('/api/classrooms', {
      sessionCookie: null,
      headers: { Authorization: 'Bearer secret-api-key' },
      env: { TMS_API_KEY: 'secret-api-key' },
    });
    const next = vi.fn(async () => new Response('ok', { status: 200 }));
    const res = await (onRequest as any)(context, next);

    expect(res.status).toBe(401);
    expect(next).not.toHaveBeenCalled();
    expect(context.locals.user).toBeUndefined();
    const data = await res.json();
    expect(data.error).toBe('UNAUTHORIZED');
  });

  test('invalid Bearer token returns 401 immediately without querying D1', async () => {
    const { context } = makeContext('/api/classrooms', {
      sessionCookie: null,
      headers: { Authorization: 'Bearer wrong-key' },
      env: { TMS_API_KEY: 'secret-api-key' },
    });
    const next = vi.fn(async () => new Response('ok', { status: 200 }));
    const res = await (onRequest as any)(context, next);

    expect(res.status).toBe(401);
    expect(mockAdminGet).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    const data = await res.json();
    expect(data.error).toBe('UNAUTHORIZED');
  });

  test('unset, empty, or whitespace-only TMS_API_KEY rejects Bearer auth with 401', async () => {
    const cases: Array<{ apiKey: string | undefined; header: string }> = [
      { apiKey: undefined, header: 'Bearer secret-api-key' },
      { apiKey: '', header: 'Bearer secret-api-key' },
      { apiKey: '   ', header: 'Bearer secret-api-key' },
      { apiKey: '', header: 'Bearer ' },
      { apiKey: 'secret-api-key', header: 'Bearer   ' },
    ];

    for (const { apiKey, header } of cases) {
      const { context } = makeContext('/api/classrooms', {
        sessionCookie: null,
        headers: { Authorization: header },
        env: apiKey === undefined ? {} : { TMS_API_KEY: apiKey },
      });
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(401);
      expect(mockAdminGet).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      const data = await res.json();
      expect(data.error).toBe('UNAUTHORIZED');
    }
  });

  test('Bearer token is NOT accepted on non-API HTML routes', async () => {
    mockAdminGet.mockResolvedValue({
      id: 'admin-1',
      username: 'admin',
      display_name: 'Admin MGMP',
      role: 'ADMIN',
      is_active: true,
    });

    for (const pagePath of ['/admin', '/']) {
      const { context, redirect } = makeContext(pagePath, {
        sessionCookie: null,
        headers: { Authorization: 'Bearer secret-api-key' },
        env: { TMS_API_KEY: 'secret-api-key' },
      });
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(302);
      expect(redirect).toHaveBeenCalledWith('/login');
      expect(context.locals.user).toBeUndefined();
      expect(mockAdminGet).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    }
  });

  test('Bearer token is NOT accepted on /api/auth/* routes', async () => {
    mockAdminGet.mockResolvedValue({
      id: 'admin-1',
      username: 'admin',
      display_name: 'Admin MGMP',
      role: 'ADMIN',
      is_active: true,
    });

    // Protected /api/auth/* route must return 401
    {
      const { context } = makeContext('/api/auth/change-password', {
        sessionCookie: null,
        headers: { Authorization: 'Bearer secret-api-key' },
        env: { TMS_API_KEY: 'secret-api-key' },
      });
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(401);
      expect(context.locals.user).toBeUndefined();
      expect(mockAdminGet).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    }

    // Public /api/auth/login passes through without setting context.locals.user
    {
      const { context } = makeContext('/api/auth/login', {
        sessionCookie: null,
        headers: { Authorization: 'Bearer secret-api-key' },
        env: { TMS_API_KEY: 'secret-api-key' },
      });
      const next = vi.fn(async () => new Response('ok', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(200);
      expect(next).toHaveBeenCalledTimes(1);
      expect(context.locals.user).toBeUndefined();
      expect(mockAdminGet).not.toHaveBeenCalled();
    }
  });
});

describe('middleware static image asset bypass', () => {
  beforeEach(() => {
    mockValidateSession.mockReset();
    mockAdminGet.mockReset();
  });

  test('serves non-API .png, .svg, and .ico requests without auth or redirects', async () => {
    for (const assetPath of [
      '/logo-smpn1kuta.png',
      '/icon.svg',
      '/favicon.ico',
      '/assets/Logo.PNG',
    ]) {
      const { context, redirect } = makeContext(assetPath, { sessionCookie: null });
      const next = vi.fn(async () => new Response('asset', { status: 200 }));
      const res = await (onRequest as any)(context, next);

      expect(res.status).toBe(200);
      expect(next).toHaveBeenCalledTimes(1);
      expect(redirect).not.toHaveBeenCalled();
      expect(mockValidateSession).not.toHaveBeenCalled();
    }
  });

  test('does not redirect /logo-smpn1kuta.png when mustChangePassword is true', async () => {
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

    const { context, redirect } = makeContext('/logo-smpn1kuta.png');
    const next = vi.fn(async () => new Response('logo', { status: 200 }));
    const res = await (onRequest as any)(context, next);

    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
    expect(mockValidateSession).not.toHaveBeenCalled();
  });

  test('does NOT bypass auth for /api/* paths ending in image extensions', async () => {
    const { context } = makeContext('/api/export.png', { sessionCookie: null });
    const next = vi.fn(async () => new Response('ok', { status: 200 }));
    const res = await (onRequest as any)(context, next);

    expect(res.status).toBe(401);
    expect(next).not.toHaveBeenCalled();
    const data = await res.json();
    expect(data.error).toBe('UNAUTHORIZED');
  });
});
