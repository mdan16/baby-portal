import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { dayRecords, eventRows, importStatus, monthDays } from '../src/lib/server/domain/read/piyolog.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな'), ('second', 'そら')`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events, piyolog.feed_fetches, piyolog.feed_state`;
});

// JST の日時
const jst = (s: string) => new Date(`${s}:00+09:00`);
const now = jst('2026-11-12T12:00');

type Ev = { id: string; type: string; at: string; child?: number; value?: number; deleted?: boolean; memo?: string };
async function insert(...evs: Ev[]) {
  for (const e of evs) {
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, value_num, memo, raw, first_seen_at, last_seen_at, deleted_at)
      values (${e.child ?? 1}, ${e.id}, ${e.type}, ${jst(e.at)}, ${e.value ?? null}, ${e.memo ?? null}, ${db.sql.json({ id: e.id })},
              now(), now(), ${e.deleted ? new Date() : null})
    `;
  }
}

describe('importStatus', () => {
  test('取り込み元ごとの件数と期間、境界は成功した取得の最も古い range_from', async () => {
    await insert(
      { id: 'text:2026-10-01T09:00:Pee:1', type: 'Pee', at: '2026-10-01T09:00' },
      { id: 'text:2026-10-03T09:00:Pee:1', type: 'Pee', at: '2026-10-03T09:00' },
      { id: 'text:2026-10-04T09:00:Pee:1', type: 'Pee', at: '2026-10-04T09:00', deleted: true },
      { id: 'f1', type: 'Pee', at: '2026-11-05T09:00' },
    );
    await db.sql`insert into piyolog.feed_state (child_id, last_success_at) values (1, ${jst('2026-11-12T11:00')})`;
    await db.sql`
      insert into piyolog.feed_fetches (child_id, started_at, finished_at, http_status, error_code, range_from) values
        (1, now(), now(), 500, 'internal_error', ${jst('2026-11-01T00:00')}),
        (1, now(), now(), 200, null, ${jst('2026-11-04T10:00')}),
        (1, now(), now(), 200, null, ${jst('2026-11-05T10:00')})
    `;
    expect(await importStatus(db.sql, 1)).toEqual({
      text: { count: 2, first: '2026-10-01', last: '2026-10-03' },
      feed: { count: 1, first: '2026-11-05', last: '2026-11-05' },
      lastSuccessAt: jst('2026-11-12T11:00'),
      boundary: jst('2026-11-04T10:00'),
    });
  });

  test('記録も取得も無いとき', async () => {
    expect(await importStatus(db.sql, 1)).toEqual({ text: null, feed: null, lastSuccessAt: null, boundary: null });
  });
});

describe('monthDays', () => {
  test('最初の記録の日から今日まで、記録の無い日も件数 0 で並ぶ（新しい日が上）', async () => {
    await insert(
      { id: 'text:a', type: 'Pee', at: '2026-11-09T23:59' },
      { id: 'f1', type: 'Formula', at: '2026-11-10T00:00', value: 100 },
      { id: 'f2', type: 'Pee', at: '2026-11-10T08:00', deleted: true },
      { id: 'f3', type: 'Pee', at: '2026-11-12T08:00' },
      { id: 'other', type: 'Pee', at: '2026-11-11T08:00', child: 2 },
    );
    const m = await monthDays(db.sql, 1, '2026-11', now);
    expect(m.days.map((d) => [d.day, d.count, d.textCount, d.feedCount])).toEqual([
      ['2026-11-12', 1, 0, 1],
      ['2026-11-11', 0, 0, 0],
      ['2026-11-10', 1, 0, 1],
      ['2026-11-09', 1, 1, 0],
    ]);
    expect(m.days[1]!.summary).toBeNull();
    expect(m.days[2]!.summary?.formulaMl).toBe(100);
    expect(m.prevMonth).toBeNull();
    expect(m.nextMonth).toBeNull();
  });

  test('前の月は月末まで、月の切り替えは最初の記録の月から今月まで', async () => {
    await insert({ id: 'f1', type: 'Pee', at: '2026-09-30T10:00' }, { id: 'f2', type: 'Pee', at: '2026-11-01T10:00' });
    const oct = await monthDays(db.sql, 1, '2026-10', now);
    expect(oct.days).toHaveLength(31);
    expect(oct.days[0]!.day).toBe('2026-10-31');
    expect(oct.days.at(-1)!.day).toBe('2026-10-01');
    expect(oct.prevMonth).toBe('2026-09');
    expect(oct.nextMonth).toBe('2026-11');
    const sep = await monthDays(db.sql, 1, '2026-09', now);
    expect(sep.days.map((d) => d.day)).toEqual(['2026-09-30']);
    expect(sep.prevMonth).toBeNull();
  });

  test('記録が1件も無い子ども', async () => {
    expect(await monthDays(db.sql, 1, '2026-11', now)).toEqual({ days: [], prevMonth: null, nextMonth: null });
  });
});

describe('dayRecords', () => {
  test('JST の日の境界、時刻の順、削除済みは件数に入らず includeDeleted のときだけ出る', async () => {
    await insert(
      { id: 'b', type: 'Pee', at: '2026-11-10T23:59' },
      { id: 'a', type: 'Pee', at: '2026-11-10T00:00' },
      { id: 'c', type: 'Formula', at: '2026-11-10T00:00', value: 80 },
      { id: 'd', type: 'Poop', at: '2026-11-10T12:00', deleted: true },
      { id: 'x', type: 'Pee', at: '2026-11-11T00:00' },
      { id: 'y', type: 'Pee', at: '2026-11-09T23:59' },
    );
    const day = await dayRecords(db.sql, 1, '2026-11-10', { type: null, includeDeleted: false });
    expect(day.rows.map((r) => r.eventId)).toEqual(['a', 'c', 'b']);
    expect(day.total).toBe(3);
    expect(day.typeCounts).toEqual([
      { type: 'Pee', count: 2 },
      { type: 'Formula', count: 1 },
    ]);
    const withDeleted = await dayRecords(db.sql, 1, '2026-11-10', { type: null, includeDeleted: true });
    expect(withDeleted.rows.map((r) => r.eventId)).toEqual(['a', 'c', 'd', 'b']);
    expect(withDeleted.rows[2]!.deletedAt).not.toBeNull();
    expect(withDeleted.total).toBe(3);
  });

  test('種類の絞り込み（知らない type は0件）', async () => {
    await insert({ id: 'a', type: 'Pee', at: '2026-11-10T09:00' }, { id: 'b', type: 'Formula', at: '2026-11-10T10:00' });
    const pee = await dayRecords(db.sql, 1, '2026-11-10', { type: 'Pee', includeDeleted: false });
    expect(pee.rows.map((r) => r.eventId)).toEqual(['a']);
    expect(pee.typeCounts).toHaveLength(2);
    expect((await dayRecords(db.sql, 1, '2026-11-10', { type: 'Unknown', includeDeleted: false })).rows).toEqual([]);
  });

  test('前の日 / 次の日は記録の無い日と削除済みだけの日を飛ばす', async () => {
    await insert(
      { id: 'a', type: 'Pee', at: '2026-11-01T09:00' },
      { id: 'b', type: 'Pee', at: '2026-11-03T09:00', deleted: true },
      { id: 'c', type: 'Pee', at: '2026-11-05T09:00' },
      { id: 'd', type: 'Pee', at: '2026-11-08T09:00', deleted: true },
      { id: 'e', type: 'Pee', at: '2026-11-09T09:00', child: 2 },
    );
    const day = await dayRecords(db.sql, 1, '2026-11-05', { type: null, includeDeleted: false });
    expect(day.prevDay).toBe('2026-11-01');
    expect(day.nextDay).toBeNull();
  });

  test('取り込み元、メモと元のデータ', async () => {
    await insert(
      { id: 'text:2026-10-01T09:00:Pee:1', type: 'Pee', at: '2026-10-01T09:00', memo: '1行目\n2行目' },
      { id: 'f1', type: 'Pee', at: '2026-10-01T10:00' },
    );
    const [t, f] = (await dayRecords(db.sql, 1, '2026-10-01', { type: null, includeDeleted: false })).rows;
    expect(t!.source).toBe('text');
    expect(t!.memo).toBe('1行目\n2行目');
    expect(t!.raw).toEqual({ id: 'text:2026-10-01T09:00:Pee:1' });
    expect(f!.source).toBe('feed');
  });

  test('睡眠の情報：closed・too_long・unpaired・start_unknown', async () => {
    await insert(
      { id: 'w0', type: 'WakeUp', at: '2026-11-10T01:00' }, // 前に寝るが無い
      { id: 's1', type: 'Sleep', at: '2026-11-10T02:00' },
      { id: 'w1', type: 'WakeUp', at: '2026-11-10T04:25' },
      { id: 's2', type: 'Sleep', at: '2026-11-10T05:00' },
      { id: 's3', type: 'Sleep', at: '2026-11-10T06:00' }, // s2 は unpaired
      { id: 'w3', type: 'WakeUp', at: '2026-11-10T23:00' }, // 17時間
    );
    const rows = await eventRows(db.sql, 1, '2026-11-10', '2026-11-10', { includeDeleted: false });
    expect(Object.fromEntries(rows.map((r) => [r.eventId, r.sleep]))).toEqual({
      w0: { status: 'start_unknown', durationMin: null },
      s1: { status: 'closed', durationMin: 145 },
      w1: null,
      s2: { status: 'unpaired', durationMin: null },
      s3: { status: 'too_long', durationMin: 1020 },
      w3: null,
    });
  });

  test('睡眠中は ongoing', async () => {
    const at = new Date(Date.now() - 30 * 60_000);
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, raw, first_seen_at, last_seen_at)
      values (1, 's', 'Sleep', ${at}, '{}', now(), now())
    `;
    const day = new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    const [r] = await eventRows(db.sql, 1, day, day, { includeDeleted: false });
    expect(r!.sleep).toEqual({ status: 'ongoing', durationMin: null });
  });
});

describe('eventRows', () => {
  test('期間の両端、types と exceptTypes、別の子どもは混ざらない', async () => {
    await insert(
      { id: 'a', type: 'Pee', at: '2026-11-01T00:00' },
      { id: 'b', type: 'Formula', at: '2026-11-02T12:00' },
      { id: 'c', type: 'Bath', at: '2026-11-03T23:59' },
      { id: 'd', type: 'Pee', at: '2026-11-04T00:00' },
      { id: 'e', type: 'Pee', at: '2026-11-02T00:00', child: 2 },
    );
    const ids = async (f: Parameters<typeof eventRows>[4]) =>
      (await eventRows(db.sql, 1, '2026-11-01', '2026-11-03', f)).map((r) => r.eventId);
    expect(await ids({ includeDeleted: false })).toEqual(['a', 'b', 'c']);
    expect(await ids({ types: ['Pee', 'Formula'], includeDeleted: false })).toEqual(['a', 'b']);
    expect(await ids({ exceptTypes: ['Pee', 'Formula'], includeDeleted: false })).toEqual(['c']);
  });
});
