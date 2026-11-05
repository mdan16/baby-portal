// JSON の API の共通処理
import { json } from '@sveltejs/kit';
import { AuthError } from '../auth/webauthn.ts';
import { log } from './context.ts';

// application/json 以外は受け付けない（フォームの送信に見せかけた他サイトからの POST を断る）
export async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new AuthError('verification_failed');
  }
  return request.json();
}

export function authFailure(e: unknown): Response {
  if (e instanceof AuthError) {
    log.warn({ code: e.code }, 'auth failed');
    return json({ error: e.code }, { status: 400 });
  }
  throw e;
}
