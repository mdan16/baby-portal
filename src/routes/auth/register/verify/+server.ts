import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { setSessionCookie, takeChallengeCookie } from '#lib/server/auth/cookies.ts';
import { AuthError, finishRegistration } from '#lib/server/auth/webauthn.ts';
import { db, rp } from '#lib/server/portal/context.ts';
import { authFailure, readJson } from '#lib/server/portal/http.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies }) => {
  try {
    const challenge = takeChallengeCookie(cookies);
    if (!challenge) throw new AuthError('challenge_invalid');
    const body = (await readJson(request)) as RegistrationResponseJSON;
    const { sessionToken } = await finishRegistration(
      { sql: db(), rp: rp(), now: new Date() },
      challenge,
      body,
      request.headers.get('user-agent'),
    );
    setSessionCookie(cookies, sessionToken);
    return json({ ok: true });
  } catch (e) {
    return authFailure(e);
  }
};
