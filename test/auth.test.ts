import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import postgres from 'postgres';
import { createInvite } from '../src/lib/server/auth/invite.ts';
import { validateSession, deleteSession, SESSION_DAYS } from '../src/lib/server/auth/session.ts';
import {
  AuthError,
  deviceLabel,
  finishLogin,
  finishRegistration,
  inviteUser,
  relyingParty,
  startLogin,
  startRegistration,
  type AuthDeps,
} from '../src/lib/server/auth/webauthn.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';
import { SoftAuthenticator } from './helpers/authenticator.ts';

const ORIGIN = 'https://portal.example.ts.net';
const rp = relyingParty(ORIGIN);
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

let db: TempDb;
let portal: postgres.Sql; // 本番と同じく portal ロールで動かす
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`alter role portal password 'portal-test'`;
  const url = new URL(db.url);
  url.username = 'portal';
  url.password = 'portal-test';
  portal = postgres(url.toString(), { max: 2, onnotice: () => {} });
});
afterAll(async () => {
  await portal.end();
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate app.auth_challenges, app.sessions, app.passkeys, app.invites, app.users restart identity cascade`;
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ'), ('mama', 'ママ')`;
});

let clock = new Date('2026-11-05T00:00:00Z');
const deps = (): AuthDeps => ({ sql: portal, rp, now: clock });
const later = (ms: number) => (clock = new Date(clock.getTime() + ms));
const MIN = 60_000;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AuthError) return e.code;
    throw e;
  }
  return 'ok';
}

// 招待 → 登録まで行い、認証器を返す
async function registered(user = 'papa'): Promise<{ authn: SoftAuthenticator; sessionToken: string }> {
  const invite = (await createInvite(db.sql, user, clock))!;
  const { options, challengeToken } = await startRegistration(deps(), invite.token);
  const authn = new SoftAuthenticator(ORIGIN, rp.id);
  const { sessionToken } = await finishRegistration(deps(), challengeToken, authn.register(options), UA);
  return { authn, sessionToken };
}

describe('招待と登録', () => {
  test('招待からパスキーを登録すると、ログイン状態になる', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    expect(await inviteUser(deps(), invite.token)).toEqual({ displayName: 'パパ' });
    const { options, challengeToken } = await startRegistration(deps(), invite.token);
    expect(options.rp.id).toBe('portal.example.ts.net');
    expect(options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    const authn = new SoftAuthenticator(ORIGIN, rp.id);
    const { sessionToken, userId } = await finishRegistration(deps(), challengeToken, authn.register(options), UA);
    expect(userId).toBe(1);
    expect(await validateSession(portal, sessionToken, clock)).toEqual({ id: 1, displayName: 'パパ' });
    const [p] = await db.sql`select device_label, device_type, transports from app.passkeys`;
    expect(p).toEqual({ device_label: 'iPhone / Safari', device_type: 'singleDevice', transports: ['internal'] });
  });

  test('DB にはトークンそのものを保存しない', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    const { challengeToken } = await startRegistration(deps(), invite.token);
    const dump = JSON.stringify(await db.sql`select * from app.invites, app.auth_challenges`);
    expect(dump).not.toContain(invite.token);
    expect(dump).not.toContain(challengeToken);
  });

  test('招待は1回しか使えない', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    const a = await startRegistration(deps(), invite.token);
    const b = await startRegistration(deps(), invite.token);
    await finishRegistration(deps(), a.challengeToken, new SoftAuthenticator(ORIGIN, rp.id).register(a.options), UA);
    expect(await code(finishRegistration(deps(), b.challengeToken, new SoftAuthenticator(ORIGIN, rp.id).register(b.options), UA))).toBe(
      'invite_invalid',
    );
    expect(await code(startRegistration(deps(), invite.token))).toBe('invite_invalid');
  });

  test('期限切れの招待・無効なユーザー・存在しない招待は使えない', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    later(24 * 60 * MIN);
    expect(await code(startRegistration(deps(), invite.token))).toBe('invite_invalid');
    const second = (await createInvite(db.sql, 'mama', clock))!;
    await db.sql`update app.users set disabled_at = now() where name = 'mama'`;
    expect(await code(startRegistration(deps(), second.token))).toBe('invite_invalid');
    expect(await code(startRegistration(deps(), 'nope'))).toBe('invite_invalid');
    expect(await createInvite(db.sql, 'nobody', clock)).toBeNull();
  });

  test('別のオリジンからの応答は通らない', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    const { options, challengeToken } = await startRegistration(deps(), invite.token);
    const res = new SoftAuthenticator(ORIGIN, rp.id).register(options, { origin: 'https://evil.example' });
    expect(await code(finishRegistration(deps(), challengeToken, res, UA))).toBe('verification_failed');
  });

  test('チャレンジは5分で切れ、失敗しても使い回せない', async () => {
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    const { options, challengeToken } = await startRegistration(deps(), invite.token);
    const authn = new SoftAuthenticator(ORIGIN, rp.id);
    later(5 * MIN);
    expect(await code(finishRegistration(deps(), challengeToken, authn.register(options), UA))).toBe('challenge_invalid');
    expect(await code(finishRegistration(deps(), challengeToken, authn.register(options), UA))).toBe('challenge_invalid');
  });
});

describe('ログイン', () => {
  test('登録したパスキーでログインでき、カウンタと最終利用日時を更新する', async () => {
    const { authn } = await registered();
    later(MIN);
    const { options, challengeToken } = await startLogin(deps());
    expect(options.allowCredentials ?? []).toEqual([]);
    const { sessionToken, userId } = await finishLogin(deps(), challengeToken, authn.authenticate(options), UA);
    expect(userId).toBe(1);
    expect(await validateSession(portal, sessionToken, clock)).not.toBeNull();
    const [p] = await db.sql`select counter::int, last_used_at from app.passkeys`;
    expect(p).toEqual({ counter: 1, last_used_at: clock });
  });

  test('カウンタが戻った応答（複製された認証器）は通らない', async () => {
    const { authn } = await registered();
    const first = await startLogin(deps());
    await finishLogin(deps(), first.challengeToken, authn.authenticate(first.options, { increment: 5 }), UA);
    const second = await startLogin(deps());
    authn.counter = 2;
    expect(await code(finishLogin(deps(), second.challengeToken, authn.authenticate(second.options, { increment: 0 }), UA))).toBe(
      'verification_failed',
    );
  });

  test('ユーザー検証（生体認証など）なしの応答は通らない', async () => {
    const { authn } = await registered();
    const { options, challengeToken } = await startLogin(deps());
    expect(await code(finishLogin(deps(), challengeToken, authn.authenticate(options, { userVerified: false }), UA))).toBe(
      'verification_failed',
    );
  });

  test('無効にしたパスキー・無効なユーザー・知らないパスキーは通らない', async () => {
    const { authn } = await registered();
    await db.sql`update app.passkeys set revoked_at = now()`;
    let s = await startLogin(deps());
    expect(await code(finishLogin(deps(), s.challengeToken, authn.authenticate(s.options), UA))).toBe('unknown_credential');

    const other = await registered('mama');
    await db.sql`update app.users set disabled_at = now() where name = 'mama'`;
    s = await startLogin(deps());
    expect(await code(finishLogin(deps(), s.challengeToken, other.authn.authenticate(s.options), UA))).toBe('unknown_credential');

    s = await startLogin(deps());
    const stranger = new SoftAuthenticator(ORIGIN, rp.id);
    expect(await code(finishLogin(deps(), s.challengeToken, stranger.authenticate(s.options), UA))).toBe('unknown_credential');
  });

  test('登録用のチャレンジではログインできない', async () => {
    const { authn } = await registered();
    const invite = (await createInvite(db.sql, 'papa', clock))!;
    const reg = await startRegistration(deps(), invite.token);
    const login = await startLogin(deps());
    expect(await code(finishLogin(deps(), reg.challengeToken, authn.authenticate(login.options), UA))).toBe('challenge_invalid');
  });
});

describe('セッション', () => {
  test('90日で切れ、1時間以上あいたアクセスで延びる', async () => {
    const { sessionToken } = await registered();
    const start = clock;
    later(30 * MIN);
    await validateSession(portal, sessionToken, clock);
    let [row] = await db.sql<{ expires_at: Date }[]>`select expires_at from app.sessions`;
    expect(row!.expires_at).toEqual(new Date(start.getTime() + SESSION_DAYS * 86_400_000)); // 1時間未満は書かない
    later(60 * MIN);
    await validateSession(portal, sessionToken, clock);
    [row] = await db.sql<{ expires_at: Date }[]>`select expires_at from app.sessions`;
    expect(row!.expires_at).toEqual(new Date(clock.getTime() + SESSION_DAYS * 86_400_000));
    later(SESSION_DAYS * 86_400_000);
    expect(await validateSession(portal, sessionToken, clock)).toBeNull();
  });

  test('ユーザーを無効にすると、既存のセッションも使えない', async () => {
    const { sessionToken } = await registered();
    await db.sql`update app.users set disabled_at = now()`;
    expect(await validateSession(portal, sessionToken, clock)).toBeNull();
  });

  test('ログアウトでセッションを消す', async () => {
    const { sessionToken } = await registered();
    await deleteSession(portal, sessionToken);
    expect(await validateSession(portal, sessionToken, clock)).toBeNull();
  });

  test('ログインのときに期限切れのセッションとチャレンジを消す', async () => {
    await registered();
    await startLogin(deps());
    later(SESSION_DAYS * 86_400_000 + MIN);
    await startLogin(deps());
    const [counts] = await db.sql`select (select count(*)::int from app.sessions) as s, (select count(*)::int from app.auth_challenges) as c`;
    expect(counts).toEqual({ s: 0, c: 1 });
  });
});

test('deviceLabel', () => {
  expect(deviceLabel(UA)).toBe('iPhone / Safari');
  expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe(
    'Mac / Chrome',
  );
  expect(deviceLabel(null)).toBeNull();
});
