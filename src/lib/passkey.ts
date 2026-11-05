// ブラウザ側のパスキーの操作（ログイン画面・招待画面から使う）
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

async function post(url: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function check(res: Response): Promise<void> {
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'failed');
}

export async function login(): Promise<void> {
  const res = await post('/auth/login/options');
  await check(res);
  const response = await startAuthentication({ optionsJSON: await res.json() });
  await check(await post('/auth/login/verify', response));
}

export async function register(inviteToken: string): Promise<void> {
  const res = await post(`/auth/invite/${encodeURIComponent(inviteToken)}/options`);
  await check(res);
  const response = await startRegistration({ optionsJSON: await res.json() });
  await check(await post('/auth/register/verify', response));
}

// 画面に出す文言。詳しい理由は出さない
export function failureMessage(e: unknown): string {
  const name = (e as { name?: string }).name;
  if (name === 'NotAllowedError' || name === 'AbortError') return 'キャンセルされました。もう一度お試しください。';
  const code = (e as Error).message;
  if (code === 'invite_invalid' || code === 'invite_already_used') return 'この招待リンクは使えません。新しいリンクをもらってください。';
  if (code === 'unknown_credential') return 'このパスキーは登録されていません。';
  return 'うまくいきませんでした。もう一度お試しください。';
}
