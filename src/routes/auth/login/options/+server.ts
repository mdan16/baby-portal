import { json } from '@sveltejs/kit';
import { setChallengeCookie } from '#lib/server/auth/cookies.ts';
import { startLogin } from '#lib/server/auth/webauthn.ts';
import { db, rp } from '#lib/server/portal/context.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
  const { options, challengeToken } = await startLogin({ sql: db(), rp: rp(), now: new Date() });
  setChallengeCookie(cookies, challengeToken);
  return json(options);
};
