const EXACT_PUBLIC_ROUTES = new Set([
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/view',
  '/view/',
]);

/**
 * Determine whether a pathname may be accessed without an authenticated teacher/admin session.
 * Note: `/view/[id]` and `/api/classrooms/[id]/matrix` are intentionally NOT public to prevent
 * leaking class rosters and grades without authentication.
 */
export function isPublicRoute(pathname: string): boolean {
  if (EXACT_PUBLIC_ROUTES.has(pathname)) {
    return true;
  }

  if (pathname === '/quiz' || pathname.startsWith('/quiz/')) {
    return true;
  }

  if (pathname.startsWith('/api/public/')) {
    return true;
  }

  return false;
}
