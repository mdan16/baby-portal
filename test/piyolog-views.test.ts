import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'テスト')`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events`;
});

type Ev = { id: string; type: string; jst: string; value?: number; left?: number; right?: number; deleted?: boolean };

// 時刻は JST（+09:00）で書く
async function insert(...evs: Ev[]) {
  for (const e of evs) {
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, value_num, left_sec, right_sec, raw, first_seen_at, last_seen_at, deleted_at)
      values (1, ${e.id}, ${e.type}, ${e.jst + '+09:00'}, ${e.value ?? null}, ${e.left ?? null}, ${e.right ?? null}, '{}', now(), now(),
              ${e.deleted ? new Date() : null})
    `;
  }
}

async function sessions() {
  return db.sql<{ sleep_event_id: string; wake_event_id: string | null; duration_min: number | null; status: string }[]>`
    select sleep_event_id, wake_event_id, duration_min, status from piyolog.sleep_sessions order by coalesce(start_at, end_at)
  `;
}

async function day(d: string) {
  const [row] = await db.sql`select * from piyolog.daily_summary where day = ${d}`;
  return row;
}

describe('sleep_sessions', () => {
  test('Sleep → WakeUp は closed', async () => {
    await insert({ id: 's1', type: 'Sleep', jst: '2026-11-01T13:00' }, { id: 'w1', type: 'WakeUp', jst: '2026-11-01T14:30' });
    expect(await sessions()).toEqual([{ sleep_event_id: 's1', wake_event_id: 'w1', duration_min: 90, status: 'closed' }]);
  });

  test('Sleep の連続、WakeUp だけ、16時間超、削除済み', async () => {
    await insert(
      { id: 'w0', type: 'WakeUp', jst: '2026-11-01T06:00' },
      { id: 's1', type: 'Sleep', jst: '2026-11-01T09:00' },
      { id: 's2', type: 'Sleep', jst: '2026-11-01T10:00' },
      { id: 'w2', type: 'WakeUp', jst: '2026-11-01T11:00' },
      { id: 's3', type: 'Sleep', jst: '2026-11-01T12:00' },
      { id: 'w3', type: 'WakeUp', jst: '2026-11-02T05:00' },
      { id: 'sx', type: 'Sleep', jst: '2026-11-02T06:00', deleted: true },
    );
    expect(await sessions()).toEqual([
      { sleep_event_id: 'w0', wake_event_id: null, duration_min: null, status: 'start_unknown' },
      { sleep_event_id: 's1', wake_event_id: null, duration_min: null, status: 'unpaired' },
      { sleep_event_id: 's2', wake_event_id: 'w2', duration_min: 60, status: 'closed' },
      { sleep_event_id: 's3', wake_event_id: 'w3', duration_min: 1020, status: 'too_long' },
    ]);
  });

  test('最後の Sleep は16時間以内なら ongoing、それより前なら unpaired', async () => {
    await insert({ id: 'old', type: 'Sleep', jst: '2026-01-01T00:00' });
    expect((await sessions())[0]!.status).toBe('unpaired');
    await db.sql`truncate piyolog.events`;
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, raw, first_seen_at, last_seen_at)
      values (1, 'now', 'Sleep', now() - interval '1 hour', '{}', now(), now())
    `;
    expect((await sessions())[0]!.status).toBe('ongoing');
  });
});

describe('daily_summary', () => {
  test('JST の日付で集計し、未入力の量は合計に含めない', async () => {
    await insert(
      { id: 'f1', type: 'Formula', jst: '2026-11-01T00:30', value: 120 }, // UTC では 10/31
      { id: 'f2', type: 'Formula', jst: '2026-11-01T12:00' }, // 量なし
      { id: 'b1', type: 'BreastFeeding', jst: '2026-11-01T15:00', left: 300 },
      { id: 'b2', type: 'BreastFeeding', jst: '2026-11-01T18:00', left: 200, right: 100 },
      { id: 'e1', type: 'ExpressedBreastMilk', jst: '2026-11-01T20:00', value: 40 },
      { id: 'p1', type: 'Pee', jst: '2026-11-01T08:00' },
      { id: 'p2', type: 'Poop', jst: '2026-11-01T09:00' },
      { id: 't1', type: 'Temperature', jst: '2026-11-01T10:00', value: 37.2 },
      { id: 't2', type: 'Temperature', jst: '2026-11-01T22:00', value: 38.1 },
      { id: 'fx', type: 'Formula', jst: '2026-11-01T23:00', value: 999, deleted: true },
    );
    expect(await day('2026-10-31')).toBeUndefined();
    expect(await day('2026-11-01')).toMatchObject({
      feeding_count: 5,
      breast_count: 2,
      breast_sec: 600,
      formula_ml: '120',
      expressed_ml: '40',
      pee_count: 1,
      poop_count: 1,
      sleep_min: null,
      max_temperature: '38.1',
    });
  });

  test('量の記録が1件もなければ 0 ではなく null', async () => {
    await insert({ id: 'p1', type: 'Pee', jst: '2026-11-01T08:00' });
    expect(await day('2026-11-01')).toMatchObject({ feeding_count: 0, formula_ml: null, breast_sec: null, pee_count: 1 });
  });

  test('日をまたぐ睡眠は JST の0時で分ける', async () => {
    await insert(
      { id: 's1', type: 'Sleep', jst: '2026-11-01T21:00' },
      { id: 'w1', type: 'WakeUp', jst: '2026-11-02T06:30' },
      { id: 's2', type: 'Sleep', jst: '2026-11-02T13:00' },
      { id: 'w2', type: 'WakeUp', jst: '2026-11-02T14:00' },
    );
    expect(await day('2026-11-01')).toMatchObject({ sleep_min: 180, feeding_count: 0 });
    expect(await day('2026-11-02')).toMatchObject({ sleep_min: 390 + 60 });
  });

  test('0時ちょうどに起きた睡眠で、翌日に 0 分の行を作らない', async () => {
    await insert({ id: 's1', type: 'Sleep', jst: '2026-11-01T22:00' }, { id: 'w1', type: 'WakeUp', jst: '2026-11-02T00:00' });
    expect(await day('2026-11-01')).toMatchObject({ sleep_min: 120 });
    // WakeUp のイベント自体があるので 11/02 の行はあるが、睡眠は null
    expect(await day('2026-11-02')).toMatchObject({ sleep_min: null });
  });
});

test('portal と poller はビューを読める', async () => {
  for (const role of ['portal', 'poller']) {
    await db.sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${role}`);
      await tx`select * from piyolog.daily_summary`;
      await tx`select * from piyolog.sleep_sessions`;
    });
  }
});
