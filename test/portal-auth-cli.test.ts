import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { CliError, invite, userAdd } from '../src/cli/commands.ts';
import { access } from '../src/lib/server/auth/access.ts';
import { sha256hex } from '../src/lib/server/auth/tokens.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

describe('access', () => {
  test('ログインしていなければ、画面はログインへ、API は 401', () => {
    expect(access('/', false)).toBe('login');
    expect(access('/timeline', false)).toBe('login');
    expect(access('/api/home', false)).toBe('unauthorized');
    expect(access('/api', false)).toBe('unauthorized');
  });

  test('認証・死活監視・静的ファイルはログインなしで通す', () => {
    for (const p of ['/healthz', '/auth/login', '/auth/invite/x', '/_app/immutable/x.js', '/manifest.webmanifest', '/icons/icon-192.png', '/service-worker.js']) {
      expect(access(p, false)).toBe('allow');
    }
    expect(access('/authx', false)).toBe('login'); // 前方一致は / 区切りで
    expect(access('/healthz/x', false)).toBe('login');
  });

  test('ログインしていれば通す', () => {
    expect(access('/', true)).toBe('allow');
    expect(access('/api/home', true)).toBe('allow');
  });
});

describe('CLI：user add / invite', () => {
  let db: TempDb;
  beforeAll(async () => {
    db = await createTempDb();
  });
  afterAll(async () => {
    await db.drop();
  });
  beforeEach(async () => {
    await db.sql`truncate app.invites, app.users restart identity cascade`;
  });

  test('ユーザーを作り、招待の URL を出す。DB にはハッシュだけ', async () => {
    expect(await userAdd(db.sql, { name: 'mama', displayName: 'ママ' })).toEqual({ id: 1 });
    const now = new Date('2026-11-05T00:00:00Z');
    const created = await invite(db.sql, { user: 'mama', origin: 'https://portal.example.ts.net' }, now);
    const token = created.url.match(/^https:\/\/portal\.example\.ts\.net\/auth\/invite\/([A-Za-z0-9_-]{43})$/)![1]!;
    expect(created.expiresAt).toEqual(new Date('2026-11-06T00:00:00Z'));
    const [row] = await db.sql`select token_hash from app.invites`;
    expect(row!.token_hash).toBe(sha256hex(token));
    expect((await invite(db.sql, { user: 'mama' })).url).toMatch(/^\/auth\/invite\//);
  });

  test('不正な引数・重複・いないユーザーは CliError', async () => {
    await expect(userAdd(db.sql, { name: 'Mama', displayName: 'x' })).rejects.toThrow(CliError);
    await expect(userAdd(db.sql, { name: 'mama' })).rejects.toThrow(CliError);
    await userAdd(db.sql, { name: 'mama', displayName: 'ママ' });
    await expect(userAdd(db.sql, { name: 'mama', displayName: 'ママ' })).rejects.toThrow('既にいます');
    await expect(invite(db.sql, { user: 'nobody' })).rejects.toThrow(CliError);
    await expect(invite(db.sql, {})).rejects.toThrow(CliError);
  });
});
