import type { APIRoute } from 'astro';
import { createDb } from '../../../db/client';
import {
  destroySession,
  SESSION_COOKIE_NAME,
} from '../../../lib/auth';

export const POST: APIRoute = async ({ locals, cookies }) => {
  const sessionId = cookies.get(SESSION_COOKIE_NAME)?.value;
  const d1 = locals.runtime?.env?.TMS_DB;

  if (d1 && sessionId) {
    try {
      const db = createDb(d1);
      await destroySession(sessionId, db);
    } catch (err) {
      console.error('Error destroying session:', err);
    }
  }

  cookies.delete(SESSION_COOKIE_NAME, {
    path: '/',
  });

  return Response.json({ success: true });
};
