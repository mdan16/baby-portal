import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import postgres from 'postgres';
import { runMigrations } from '../src/lib/server/db/migrate.ts';
import { createLogger } from '../src/lib/server/log.ts';
import { backoffMs, pollChild, type PollDeps } from '../src/lib/server/piyolog/sync.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';
import { startFakeFeed, type FakeFeed } from './helpers/fake-feed.ts';

let db: TempDb;
let feed: FakeFeed;
let clock: Date;
let logLines: string[];
let deps: PollDeps;
const SECRET = 'super-secret-feed-token';
const child = { id: 1, slug: 'first' };

beforeAll(async () => {
  db = await createTempDb();
  feed = await startFakeFeed();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'テスト')`;
});
afterAll(async () => {
  await feed.close();
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events, piyolog.feed_fetches, piyolog.feed_state`;
  clock = new Date('2026-11-04T03:00:00Z');
  logLines = [];
  deps = {
    sql: db.sql,
    logger: createLogger({ write: (l) => logLines.push(l) }, 'debug'),
    feedUrl: (slug) => (slug === 'first' ? feed.url(SECRET) : undefined),
    now: () => clock,
    random: () => 0,
  };
});

type Rec = Record<string, unknown>;
const H = 3600_000;

// clock を generated_at・range.to にした24時間分のレスポンス
function body(records: Rec[]) {
  return {
    schema_version: 1,
    generated_at: clock.toISOString(),
    range: { from: new Date(clock.getTime() - 24 * H).toISOString(), to: clock.toISOString() },
    records,
  };
}
const at = (hoursAgo: number) => new Date(clock.getTime() - hoursAgo * H).toISOString();
const formula = (id: string, hoursAgo: number, ml: number): Rec => ({
  event_id: id, datetime: at(hoursAgo), type: 'Formula', value: { value: ml, unit: 'ml' },
});
const advance = (minutes: number) => {
  clock = new Date(clock.getTime() + minutes * 60_000);
};

async function events() {
  return db.sql<{ event_id: string; value_num: string | null; deleted_at: Date | null; content_changed_at: Date | null; occurred_at: Date }[]>`
    select event_id, value_num, deleted_at, content_changed_at, occurred_at from piyolog.events order by event_id
  `;
}
async function state() {
  const [s] = await db.sql<{ consecutive_failures: number; next_allowed_at: Date | null; last_error_code: string | null; last_success_at: Date | null }[]>`
    select consecutive_failures, next_allowed_at, last_error_code, last_success_at from piyolog.feed_state
  `;
  return s!;
}

describe('同期', () => {
  test('新規 → 編集 → 削除 → 復活', async () => {
    feed.respond({ status: 200, body: body([formula('a', 5, 120), formula('b', 3, 100)]) });
    expect(await pollChild(deps, child)).toEqual({ kind: 'synced', counts: { records: 2, inserted: 2, changed: 0, deleted: 0, restored: 0 } });

    advance(2);
    feed.respond({ status: 200, body: body([formula('a', 5 + 2 / 60, 150), formula('b', 3 + 2 / 60, 100)]) });
    expect(await pollChild(deps, child)).toMatchObject({ counts: { inserted: 0, changed: 1, deleted: 0 } });
    let rows = await events();
    expect(rows.find((r) => r.event_id === 'a')).toMatchObject({ value_num: '150', content_changed_at: clock });
    expect(rows.find((r) => r.event_id === 'b')!.content_changed_at).toBeNull();

    advance(2);
    feed.respond({ status: 200, body: body([formula('a', 5 + 4 / 60, 150)]) });
    expect(await pollChild(deps, child)).toMatchObject({ counts: { deleted: 1 } });
    rows = await events();
    expect(rows.find((r) => r.event_id === 'b')!.deleted_at).toEqual(clock);

    advance(2);
    feed.respond({ status: 200, body: body([formula('a', 5 + 6 / 60, 150), formula('b', 3 + 6 / 60, 100)]) });
    expect(await pollChild(deps, child)).toMatchObject({ counts: { restored: 1, deleted: 0 } });
    rows = await events();
    expect(rows.find((r) => r.event_id === 'b')!.deleted_at).toBeNull();
  });

  test('範囲外になった古い記録は消さない', async () => {
    feed.respond({ status: 200, body: body([formula('old', 23, 100)]) });
    await pollChild(deps, child);
    advance(120); // old は range.from より前になる
    feed.respond({ status: 200, body: body([]) });
    expect(await pollChild(deps, child)).toMatchObject({ counts: { records: 0, deleted: 0 } });
    expect((await events())[0]!.deleted_at).toBeNull();
  });

  test('同じ event_id が重複していても失敗しない（後のものを使う）', async () => {
    feed.respond({ status: 200, body: body([formula('a', 5, 120), formula('a', 5, 130)]) });
    expect(await pollChild(deps, child)).toMatchObject({ counts: { records: 1, inserted: 1 } });
    expect((await events())[0]!.value_num).toBe('130');
  });

  test('授乳の秒数が小数でも同期できる', async () => {
    const breast = { event_id: 'bf', datetime: at(1), type: 'BreastFeeding', leftTime: 345.6121660471, rightTime: 120.4 };
    feed.respond({ status: 200, body: body([breast]) });
    expect(await pollChild(deps, child)).toMatchObject({ kind: 'synced', counts: { inserted: 1 } });
    const [row] = await db.sql<{ left_sec: number; right_sec: number }[]>`select left_sec, right_sec from piyolog.events`;
    expect(row).toEqual({ left_sec: 346, right_sec: 120 });
  });

  test('前回より古い generated_at のレスポンスは捨てる', async () => {
    feed.respond({ status: 200, body: body([formula('a', 5, 120)]) });
    const staleBody = body([]);
    staleBody.generated_at = new Date(clock.getTime() - 60_000).toISOString();
    await pollChild(deps, child);
    advance(2);
    feed.respond({ status: 200, body: staleBody });
    expect(await pollChild(deps, child)).toEqual({ kind: 'stale' });
    expect((await events())[0]!.deleted_at).toBeNull();
    expect((await state()).consecutive_failures).toBe(0);
  });
});

describe('失敗時', () => {
  const failures: [string, Parameters<FakeFeed['respond']>[0] | 'body2', string][] = [
    ['404', { status: 404, body: { error: { code: 'feed_unavailable' } } }, 'feed_unavailable'],
    ['413', { status: 413 }, 'feed_response_too_large'],
    ['429', { status: 429 }, 'rate_limit_exceeded'],
    ['500', { status: 500 }, 'server_error'],
    ['JSON でない', { status: 200, raw: 'oops' }, 'invalid_json'],
    ['schema_version 2', 'body2', 'schema_mismatch'],
    ['壊れたレコード', { status: 200, body: { schema_version: 1, generated_at: 'x', range: {}, records: [] } }, 'parse_error'],
  ];

  test.each(failures)('%s では events を変えず、バックオフする', async (_, response, code) => {
    feed.respond({ status: 200, body: body([formula('a', 5, 120), formula('b', 3, 100)]) });
    await pollChild(deps, child);
    const before = await events();

    advance(2);
    feed.respond(response === 'body2' ? { status: 200, body: { ...body([]), schema_version: 2 } } : response);
    expect(await pollChild(deps, child)).toMatchObject({ kind: 'failed', code });
    expect(await events()).toEqual(before);
    const s = await state();
    expect(s).toMatchObject({ consecutive_failures: 1, last_error_code: code });
    expect(s.next_allowed_at).toEqual(new Date(clock.getTime() + 60_000));

    const [f] = await db.sql`select error_code, n_records from piyolog.feed_fetches order by id desc limit 1`;
    expect(f).toMatchObject({ error_code: code, n_records: null });
  });

  test('バックオフ中はアクセスせず、期限後に成功したらリセットする', async () => {
    feed.respond({ status: 500 });
    await pollChild(deps, child);
    const requests = feed.requests.length;

    advance(0.5);
    expect(await pollChild(deps, child)).toEqual({ kind: 'skipped' });
    expect(feed.requests.length).toBe(requests);

    advance(1);
    await pollChild(deps, child); // 2回目の失敗 → 2分
    expect((await state()).next_allowed_at).toEqual(new Date(clock.getTime() + 2 * 60_000));

    advance(2);
    feed.respond({ status: 200, body: body([]) });
    expect(await pollChild(deps, child)).toMatchObject({ kind: 'synced' });
    expect(await state()).toMatchObject({ consecutive_failures: 0, next_allowed_at: null, last_error_code: null, last_success_at: clock });
  });

  test('URL が設定されていない', async () => {
    expect(await pollChild({ ...deps, feedUrl: () => undefined }, child)).toMatchObject({ kind: 'failed', code: 'missing_url' });
  });

  test('ログに秘密URLが出ない', async () => {
    for (const r of [{ status: 200, body: body([formula('a', 1, 1)]) }, { status: 404 }, { status: 500 }]) {
      feed.respond(r);
      await db.sql`update piyolog.feed_state set next_allowed_at = null`;
      await pollChild(deps, child);
    }
    expect(logLines.length).toBeGreaterThan(0);
    expect(logLines.join('')).not.toContain(SECRET);
  });
});

test('poller ロールの権限だけで同期できる', async () => {
  await runMigrations(db.url, { passwords: { poller: 'poller-test' } });
  const url = new URL(db.url);
  url.username = 'poller';
  url.password = 'poller-test';
  const pollerSql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    feed.respond({ status: 200, body: body([formula('a', 5, 120)]) });
    expect(await pollChild({ ...deps, sql: pollerSql }, child)).toMatchObject({ kind: 'synced', counts: { inserted: 1 } });
    feed.respond({ status: 500 });
    advance(2);
    expect(await pollChild({ ...deps, sql: pollerSql }, child)).toMatchObject({ kind: 'failed' });
  } finally {
    await pollerSql.end();
  }
});

test('backoffMs', () => {
  expect(backoffMs(1, () => 0)).toBe(60_000);
  expect(backoffMs(3, () => 0)).toBe(4 * 60_000);
  expect(backoffMs(20, () => 0)).toBe(60 * 60_000);
  expect(backoffMs(1, () => 0.999)).toBeLessThan(90_000);
});
