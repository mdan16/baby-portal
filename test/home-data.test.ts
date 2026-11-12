import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { getHome } from '../src/lib/server/domain/read/home.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name, birth_date) values ('first', 'はな', '2026-09-01')`;
  await db.sql`insert into piyolog.feed_state (child_id, url_issued_at, last_success_at) values (1, '2026-11-05', now())`;
  await db.sql`insert into app.system_status (key, ok, message, at) values ('backup', true, 'abc123', now())`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events`;
});

const MIN = 60_000;
// ongoing の判定はビューが DB の now() で行うので、時刻は実際の現在時刻からの相対で作る
const now = new Date();
const ago = (minutes: number) => new Date(now.getTime() - minutes * MIN);

type Ev = { id: string; type: string; at: Date; value?: number; left?: number; right?: number; deleted?: boolean };
async function insert(...evs: Ev[]) {
  for (const e of evs) {
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, value_num, left_sec, right_sec, memo, raw, first_seen_at, last_seen_at, deleted_at)
      values (1, ${e.id}, ${e.type}, ${e.at}, ${e.value ?? null}, ${e.left ?? null}, ${e.right ?? null}, 'メモ', '{}', now(), now(),
              ${e.deleted ? new Date() : null})
    `;
  }
}

describe('getHome', () => {
  test('記録が無いとき：最新は null、今日の件数は 0・量は null', async () => {
    const home = await getHome(db.sql, now);
    const c = home.children[0]!;
    expect(c.child).toEqual({ id: 1, displayName: 'はな', birthDate: '2026-09-01' });
    expect(c.lastFormula).toBeNull();
    expect(c.lastBreast).toBeNull();
    expect(c.lastPee).toBeNull();
    expect(c.today).toEqual({
      feedingCount: 0,
      breastCount: 0,
      breastSec: null,
      formulaMl: null,
      expressedMl: null,
      peeCount: 0,
      poopCount: 0,
      sleepMin: null,
    });
    expect(c.sleepBand).toEqual([]);
    expect(c.sleepingSince).toBeNull();
    expect(home.alerts).toEqual([]);
  });

  test('最新のミルクと母乳をそれぞれ返す：削除済み・未来の記録・搾母乳は使わない', async () => {
    await insert(
      { id: 'b0', type: 'BreastFeeding', at: ago(180), left: 60 },
      { id: 'b1', type: 'BreastFeeding', at: ago(120), left: 300, right: 240 },
      { id: 'b2', type: 'BreastFeeding', at: ago(20), left: 60, deleted: true },
      { id: 'e1', type: 'ExpressedBreastMilk', at: ago(15), value: 40 },
      { id: 'f1', type: 'Formula', at: ago(60), value: 100 },
      { id: 'f2', type: 'Formula', at: ago(30), value: 80, deleted: true },
      { id: 'f3', type: 'Formula', at: new Date(now.getTime() + 10 * MIN), value: 50 },
      { id: 'p1', type: 'Pee', at: ago(10) },
    );
    const c = (await getHome(db.sql, now)).children[0]!;
    expect(c.lastFormula).toEqual({ type: 'Formula', at: ago(60), ml: 100, leftSec: null, rightSec: null });
    expect(c.lastBreast).toEqual({ type: 'BreastFeeding', at: ago(120), ml: null, leftSec: 300, rightSec: 240 });
    expect(c.lastPee).toEqual(ago(10));
    expect(c.lastPoop).toBeNull();
  });

  test('memo は返さない', async () => {
    await insert({ id: 'f1', type: 'Formula', at: ago(60), value: 100 });
    expect(JSON.stringify(await getHome(db.sql, now))).not.toContain('メモ');
  });

  test('睡眠帯：24時間の範囲に切り詰め、睡眠中は now まで', async () => {
    await insert(
      { id: 's0', type: 'Sleep', at: ago(26 * 60) },
      { id: 'w0', type: 'WakeUp', at: ago(23 * 60) }, // 範囲の前から掛かる
      { id: 's1', type: 'Sleep', at: ago(10 * 60) },
      { id: 'w1', type: 'WakeUp', at: ago(9 * 60) },
      { id: 's2', type: 'Sleep', at: ago(40) }, // 睡眠中
    );
    const c = (await getHome(db.sql, now)).children[0]!;
    expect(c.sleepBand).toEqual([
      { start: ago(24 * 60), end: ago(23 * 60), ongoing: false },
      { start: ago(10 * 60), end: ago(9 * 60), ongoing: false },
      { start: ago(40), end: now, ongoing: true },
    ]);
    expect(c.sleepingSince).toEqual(ago(40));
  });

  test('今日の集計は daily_summary の JST の今日の行', async () => {
    const jstMidnight = new Date(`${new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)}T00:00:00+09:00`);
    const todayAt = (m: number) => new Date(jstMidnight.getTime() + m * MIN);
    if (now.getTime() - jstMidnight.getTime() < 3 * MIN) return; // JST の 0時直後は「今日」の記録を作れない
    await insert(
      { id: 'f1', type: 'Formula', at: todayAt(1), value: 100 },
      { id: 'b1', type: 'BreastFeeding', at: todayAt(2), left: 60 },
      { id: 'p1', type: 'Pee', at: todayAt(2) },
      { id: 'y', type: 'Formula', at: new Date(jstMidnight.getTime() - MIN), value: 999 }, // 昨日
    );
    const c = (await getHome(db.sql, now)).children[0]!;
    expect(c.today).toMatchObject({ feedingCount: 2, breastCount: 1, breastSec: 60, formulaMl: 100, expressedMl: null, peeCount: 1 });
  });

  test('バックアップの状態もアラートにする', async () => {
    await db.sql`update app.system_status set ok = false where key = 'backup'`;
    try {
      expect((await getHome(db.sql, now)).alerts).toEqual([
        { level: 'warn', code: 'backup_failed', childId: null, message: 'バックアップに失敗しています' },
      ]);
    } finally {
      await db.sql`update app.system_status set ok = true where key = 'backup'`;
    }
  });

  test('アラートは子どもごとに出し、警告を先に並べる', async () => {
    await db.sql`insert into piyolog.children (slug, display_name) values ('second', 'そら')`;
    await db.sql`update piyolog.feed_state set last_success_at = ${ago(45)} where child_id = 1`;
    const home = await getHome(db.sql, now);
    expect(home.children.map((c) => c.child.displayName)).toEqual(['はな', 'そら']);
    expect(home.alerts.map((a) => [a.childId, a.code])).toEqual([
      [2, 'feed_never'],
      [1, 'feed_stale_30m'],
    ]);
  });
});
