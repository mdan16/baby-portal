import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { access } from '#lib/server/auth/access.ts';
import { SESSION_COOKIE } from '#lib/server/auth/cookies.ts';
import { validateSession } from '#lib/server/auth/session.ts';
import { db } from '#lib/server/portal/context.ts';

export const handle: Handle = async ({ event, resolve }) => {
  const token = event.cookies.get(SESSION_COOKIE);
  event.locals.user = token ? await validateSession(db(), token, new Date()) : null;
  const result = access(event.url.pathname, event.locals.user !== null);
  if (result === 'unauthorized') return new Response('unauthorized', { status: 401 });
  if (result === 'login') redirect(303, '/auth/login');
  return resolve(event);
};
