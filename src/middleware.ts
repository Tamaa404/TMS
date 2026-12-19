import { defineMiddleware } from 'astro:middleware';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from './db/client';
import { users } from './db/schema';
import { constantTimeEqual, validateSession, SESSION_COOKIE_NAME } from './lib/auth';
import { isPublicRoute } from './lib/publicRoutes';

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = new URL(context.request.url);

  // Allow static assets and public system files
  if (
    pathname.startsWith('/_astro/') ||
    pathname.startsWith('/favicon.') ||
    pathname === '/robots.txt' ||
    (!pathname.startsWith('/api/') && /\.(png|svg|ico)$/i.test(pathname))
  ) {
    return next();
  }

  const publicRoute = isPublicRoute(pathname);

  const sessionId = context.cookies.get(SESSION_COOKIE_NAME)?.value;
  const env = context.locals.runtime?.env;
  const d1 = env?.TMS_DB;

  if (d1 && sessionId) {
    try {
      const db = createDb(d1);
      const sessionData = await validateSession(sessionId, db);
      if (sessionData) {
        context.locals.user = sessionData.user;
      }
    } catch (err) {
      console.error('Session validation error:', err);
    }
  }

  // If already authenticated and navigating to login, redirect to dashboard or password change
  if (pathname === '/login' && context.locals.user) {
    return context.redirect(
      context.locals.user.mustChangePassword ? '/settings/password' : '/',
    );
  }

  // Public routes allowed without authentication
  if (publicRoute) {
    return next();
  }

  // Scoped Bearer API key auth for non-auth, non-public /api/* routes (bot/CLI automation)
  if (
    !context.locals.user &&
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/auth/')
  ) {
    const authHeader = context.request.headers.get('Authorization');
    if (authHeader && /^Bearer(?:\s|$)/i.test(authHeader)) {
      const token = authHeader.slice(6).trim();
      const expectedKey = env?.TMS_API_KEY?.trim() ?? '';

      if (!expectedKey || !token || !constantTimeEqual(token, expectedKey)) {
        return new Response(
          JSON.stringify({ error: 'UNAUTHORIZED', message: 'Invalid API key' }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      if (!d1) {
        return new Response(
          JSON.stringify({ error: 'UNAUTHORIZED', message: 'Database unavailable' }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }

      try {
        const db = createDb(d1);
        const adminRow = await db
          .select({
            id: users.id,
            username: users.username,
            display_name: users.display_name,
            role: users.role,
            is_active: users.is_active,
          })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), eq(users.is_active, true)))
          .orderBy(asc(users.id))
          .limit(1)
          .get();

        if (!adminRow) {
          return new Response(
            JSON.stringify({ error: 'UNAUTHORIZED', message: 'No active admin user available' }),
            {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }

        context.locals.user = {
          id: adminRow.id,
          username: adminRow.username,
          displayName: adminRow.display_name ?? null,
          role: 'ADMIN',
          isActive: true,
          mustChangePassword: false,
        };
      } catch (err) {
        console.error('Bearer API key auth error:', err);
        return new Response(
          JSON.stringify({ error: 'UNAUTHORIZED', message: 'Authentication failed' }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
    }
  }

  // Enforce authentication on all protected routes
  if (!context.locals.user) {
    if (pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({ error: 'UNAUTHORIZED', message: 'Authentication required' }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
    return context.redirect('/login');
  }

  // Enforce password change server-side before accessing any other protected route
  if (context.locals.user.mustChangePassword) {
    const allowed =
      pathname === '/settings/password' ||
      pathname === '/settings/password/' ||
      pathname === '/api/auth/change-password' ||
      pathname === '/api/auth/logout';
    if (!allowed) {
      if (pathname.startsWith('/api/')) {
        return new Response(
          JSON.stringify({
            error: 'PASSWORD_CHANGE_REQUIRED',
            code: 'PASSWORD_CHANGE_REQUIRED',
            message: 'You must change your password before accessing this resource',
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return context.redirect('/settings/password');
    }
  }

  // Enforce ADMIN role on /admin pages and /api/admin/* endpoints
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (context.locals.user.role !== 'ADMIN' || !context.locals.user.isActive) {
      return context.redirect('/');
    }
  }
  if (pathname.startsWith('/api/admin/')) {
    if (context.locals.user.role !== 'ADMIN' || !context.locals.user.isActive) {
      return new Response(
        JSON.stringify({ error: 'FORBIDDEN', message: 'Admin privileges required' }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }
  }

  return next();
});
