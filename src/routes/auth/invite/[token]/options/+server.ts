import { json } from '@sveltejs/kit';
import { setChallengeCookie } from '#lib/server/auth/cookies.ts';
import { startRegistration } from '#lib/server/auth/webauthn.ts';
import { db, rp } from '#lib/server/portal/context.ts';
import { authFailure } from '#lib/server/portal/http.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, cookies }) => {
  try {
    const { options, challengeToken } = await startRegistration({ sql: db(), rp: rp(), now: new Date() }, params.token);
    setChallengeCookie(cookies, challengeToken);
    return json(options);
  } catch (e) {
    return authFailure(e);
  }
};
