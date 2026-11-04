import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { childAdd, CliError, feedRotated, feedStatus } from '../src/cli/commands.ts';
import { createLogger } from '../src/lib/server/log.ts';
import { feedUrlEnvName, runPoller } from '../src/poller/run.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';
import { startFakeFeed, type FakeFeed } from './helpers/fake-feed.ts';

const exec = promisify(execFile);

let db: TempDb;
let feed: FakeFeed;
beforeAll(async () => {
  db = await createTempDb();
  feed = await startFakeFeed();
});
afterAll(async () => {
  await feed.close();
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events, piyolog.feed_fetches, piyolog.feed_state, piyolog.children restart identity cascade`;
});

const emptyFeed = () => {
  const now = new Date();
  return {
    schema_version: 1,
    generated_at: now.toISOString(),
    range: { from: new Date(now.getTime() - 86400_000).toISOString(), to: now.toISOString() },
    records: [{ event_id: 'x', datetime: new Date(now.getTime() - 60_000).toISOString(), type: 'Pee' }],
  };
};

test('feedUrlEnvName', () => {
  expect(feedUrlEnvName('first')).toBe('PIYOLOG_FEED_URL_FIRST');
  expect(feedUrlEnvName('second-kid')).toBe('PIYOLOG_FEED_URL_SECOND_KID');
});

describe('CLI コマンド', () => {
  test('child add は feed_state も作る。不正な引数は CliError', async () => {
    await childAdd(db.sql, { slug: 'first', name: 'テスト', birthDate: '2026-05-01' });
    const [s] = await db.sql`select count(*)::int as n from piyolog.feed_state`;
    expect(s!.n).toBe(1);
    await expect(childAdd(db.sql, { slug: 'Bad Slug', name: 'x' })).rejects.toBeInstanceOf(CliError);
    await expect(childAdd(db.sql, { slug: 'b', name: 'x', birthDate: '2026/05/01' })).rejects.toBeInstanceOf(CliError);
  });

  test('feed rotated は発行日を記録し、失敗状態をリセットする', async () => {
    await childAdd(db.sql, { slug: 'first', name: 'テスト' });
    await db.sql`update piyolog.feed_state set consecutive_failures = 5, next_allowed_at = now() + interval '1 hour', last_error_code = 'feed_unavailable'`;
    await feedRotated(db.sql, { child: 'first', issuedAt: '2026-11-04' });
    const [row] = await feedStatus(db.sql);
    expect(row).toMatchObject({
      slug: 'first', url_issued_at: '2026-11-04', expires_on: '2027-02-02',
      consecutive_failures: 0, next_allowed_at: null, last_error_code: null,
    });
    await expect(feedRotated(db.sql, { child: 'nobody', issuedAt: '2026-11-04' })).rejects.toThrow('登録されていません');
  });
});

describe('runPoller', () => {
  test('子どもを順に取得し、間隔を空ける', async () => {
    await childAdd(db.sql, { slug: 'first', name: 'A' });
    await childAdd(db.sql, { slug: 'second', name: 'B' });
    feed.respond({ status: 200, body: emptyFeed() });
    const sleeps: number[] = [];
    const results = await runPoller({
      sql: db.sql,
      logger: createLogger({ write: () => {} }),
      feedUrl: (slug) => (slug === 'first' ? feed.url() : undefined),
      gapMs: 123,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(results.map((r) => [r.child, r.outcome.kind])).toEqual([['first', 'synced'], ['second', 'failed']]);
    expect(sleeps).toEqual([123]);
  });
});

describe('エントリポイント（実プロセス）', () => {
  const run = (script: string, args: string[], env: Record<string, string>) =>
    exec('npx', ['tsx', script, ...args], { env: { ...process.env, ...env } }).then(
      (r) => ({ code: 0, out: r.stdout + r.stderr }),
      (e) => ({ code: e.code as number, out: `${e.stdout}${e.stderr}` }),
    );

  test('cli で登録し、poller が取得する。失敗しても終了コード 0、ログに URL が出ない', async () => {
    const SECRET = 'e2e-secret-token';
    const add = await run('src/cli/main.ts', ['child', 'add', '--slug', 'first', '--name', 'テスト'], { DATABASE_URL: db.url });
    expect(add).toMatchObject({ code: 0 });
    expect(add.out).toContain('PIYOLOG_FEED_URL_FIRST');

    feed.respond({ status: 200, body: emptyFeed() });
    const env = { DATABASE_URL: db.url, PIYOLOG_FEED_URL_FIRST: feed.url(SECRET) };
    const ok = await run('src/poller/main.ts', [], env);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('synced');

    feed.respond({ status: 404 });
    await db.sql`update piyolog.feed_state set next_allowed_at = null`;
    const ng = await run('src/poller/main.ts', [], env);
    expect(ng.code).toBe(0);
    expect(ng.out).toContain('feed_unavailable');
    expect(ok.out + ng.out).not.toContain(SECRET);

    const status = await run('src/cli/main.ts', ['feed', 'status'], { DATABASE_URL: db.url });
    expect(status.code).toBe(0);
    expect(status.out).toContain('feed_unavailable');
  }, 60_000);

  test('DB に接続できなければ終了コード 1', async () => {
    const r = await run('src/poller/main.ts', [], { DATABASE_URL: 'postgres://x:y@127.0.0.1:1/none' });
    expect(r.code).toBe(1);
  }, 60_000);

  test('不明なコマンドは使い方を出して終了コード 2', async () => {
    const r = await run('src/cli/main.ts', ['nope'], { DATABASE_URL: db.url });
    expect(r).toMatchObject({ code: 2 });
    expect(r.out).toContain('usage');
  }, 60_000);
});
