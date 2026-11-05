// Cookie の名前と属性（docs/design.md 5.1.1）
import type { Cookies } from '@sveltejs/kit';
import { SESSION_DAYS } from './session.ts';

export const SESSION_COOKIE = 'sid';
export const CHALLENGE_COOKIE = 'wa_chal';

export function setSessionCookie(cookies: Cookies, token: string) {
  cookies.set(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function setChallengeCookie(cookies: Cookies, token: string) {
  cookies.set(CHALLENGE_COOKIE, token, { path: '/auth', httpOnly: true, secure: true, sameSite: 'strict', maxAge: 300 });
}

export function takeChallengeCookie(cookies: Cookies): string | undefined {
  const token = cookies.get(CHALLENGE_COOKIE);
  cookies.delete(CHALLENGE_COOKIE, { path: '/auth' });
  return token;
}
