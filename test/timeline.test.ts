import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { eventFilter, healthBetween, mondayOf, timeline } from '../src/lib/server/domain/read/timeline.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな'), ('second', 'そら')`;
  await db.sql`insert into app.users (name, display_name) values ('a', 'A')`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate piyolog.events, health.visits, health.medications, health.vaccinations, health.notes cascade`;
});

const jst = (s: string) => new Date(`${s}:00+09:00`);
const now = jst('2026-11-12T12:00'); // 木曜

type Ev = { id: string; type: string; at: string; child?: number; deleted?: boolean };
async function insert(...evs: Ev[]) {
  for (const e of evs) {
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, raw, first_seen_at, last_seen_at, deleted_at)
      values (${e.child ?? 1}, ${e.id}, ${e.type}, ${jst(e.at)}, '{}', now(), now(), ${e.deleted ? new Date() : null})
    `;
  }
}
const common = (child = 1) => ({ child_id: child, recorded_by: 1, source: 'manual' });
async function visit(day: string, o: { child?: number; deleted?: boolean; facility?: string } = {}) {
  await db.sql`insert into health.visits ${db.sql({
    ...common(o.child),
    visit_date: day,
    facility: o.facility ?? 'クリニック',
    reason: '鼻水',
    diagnosis: null,
    deleted_at: o.deleted ? new Date() : null,
  })}`;
}
async function med(start: string | null, end: string | null, name = '薬A') {
  await db.sql`insert into health.medications ${db.sql({ ...common(), name, start_date: start, end_date: end, dosage_note: '1日3回' })}`;
}

describe('mondayOf', () => {
  test('月曜〜日曜', () => {
    expect(mondayOf('2026-11-09')).toBe('2026-11-09'); // 月
    expect(mondayOf('2026-11-12')).toBe('2026-11-09'); // 木
    expect(mondayOf('2026-11-15')).toBe('2026-11-09'); // 日
  });
});

describe('eventFilter', () => {
  test('分類 → type の条件', () => {
    expect(eventFilter([])).toEqual({});
    expect(eventFilter(['diaper', 'sleep'])).toEqual({ types: ['Sleep', 'WakeUp', 'Pee', 'Poop'] });
    expect(eventFilter(['health'])).toBeNull();
    const other = eventFilter(['other', 'diaper'])!;
    expect(other.types).toBeUndefined();
    expect(other.exceptTypes).toContain('Formula');
    expect(other.exceptTypes).not.toContain('Pee');
  });
});

describe('healthBetween', () => {
  test('日の上に種類の順（受診 → 薬 → 予防接種 → メモ）、削除済みと別の子どもは出ない', async () => {
    await db.sql`insert into health.notes ${db.sql({ ...common(), body: '夜泣き\n抱っこ', note_date: '2026-11-10', tags: ['夜'] })}`;
    await db.sql`insert into health.vaccinations ${db.sql({ ...common(), vaccinated_on: '2026-11-10', vaccine_name: 'B', dose_number: 2 })}`;
    await med('2026-11-10', '2026-11-12');
    await visit('2026-11-10');
    await visit('2026-11-10', { deleted: true });
    await visit('2026-11-10', { child: 2 });
    const items = await healthBetween(db.sql, 1, '2026-11-10', '2026-11-10');
    expect(items.map((i) => [i.kind, i.tag, i.title, i.detail])).toEqual([
      ['visit', '受診', 'クリニック', '鼻水'],
      ['medication', '飲みはじめ', '薬A', '1日3回'],
      ['vaccination', '予防接種', 'B 2回目', null],
      ['note', 'メモ', '夜泣き\n抱っこ', '夜'],
    ]);
  });

  test('薬の飲みはじめ・飲み終わり・同じ日', async () => {
    await med('2026-11-01', '2026-11-11', '長い');
    await med('2026-11-11', '2026-11-11', '1日だけ');
    await med('2026-11-11', null, '終わり未定');
    const items = await healthBetween(db.sql, 1, '2026-11-09', '2026-11-15');
    expect(items.map((i) => [i.day, i.title, i.tag])).toEqual([
      ['2026-11-11', '長い', '飲み終わり'],
      ['2026-11-11', '1日だけ', 'この日だけ'],
      ['2026-11-11', '終わり未定', '飲みはじめ'],
    ]);
  });

  test('メモの日付が無ければ作った日（JST）', async () => {
    await db.sql`insert into health.notes ${db.sql({ ...common(), body: 'x', note_date: null, created_at: jst('2026-11-11T00:30') })}`;
    expect((await healthBetween(db.sql, 1, '2026-11-11', '2026-11-11')).map((i) => i.title)).toEqual(['x']);
    expect(await healthBetween(db.sql, 1, '2026-11-10', '2026-11-10')).toEqual([]);
  });
});

describe('timeline', () => {
  test('1日の記録は JST の日の境界で切り、削除済みと別の子どもは出ない', async () => {
    await insert(
      { id: 'a', type: 'Pee', at: '2026-11-11T00:00' },
      { id: 'b', type: 'Formula', at: '2026-11-11T23:59' },
      { id: 'c', type: 'Pee', at: '2026-11-10T23:59' },
      { id: 'd', type: 'Pee', at: '2026-11-11T12:00', deleted: true },
      { id: 'e', type: 'Pee', at: '2026-11-11T12:00', child: 2 },
    );
    const t = await timeline(db.sql, 1, '2026-11-11', [], now);
    expect(t.events.map((e) => e.eventId)).toEqual(['a', 'b']);
    expect(t.summary?.peeCount).toBe(1);
  });

  test('週の帯：月〜日、今日より後といちばん古い日より前は範囲の外、健康記録の印', async () => {
    await insert({ id: 'a', type: 'Pee', at: '2026-11-10T09:00' });
    await visit('2026-11-11');
    await visit('2026-11-12', { deleted: true });
    const t = await timeline(db.sql, 1, '2026-11-12', [], now);
    expect(t.week.map((w) => [w.day, w.inRange, w.hasHealth, w.summary?.peeCount ?? null])).toEqual([
      ['2026-11-09', false, false, null],
      ['2026-11-10', true, false, 1],
      ['2026-11-11', true, true, null],
      ['2026-11-12', true, false, null],
      ['2026-11-13', false, false, null],
      ['2026-11-14', false, false, null],
      ['2026-11-15', false, false, null],
    ]);
    expect(t.oldestDay).toBe('2026-11-10');
    expect(t.prevDay).toBe('2026-11-11');
    expect(t.nextDay).toBeNull();
    expect(t.prevWeek).toBeNull(); // 前の週はまるごと範囲の外
    expect(t.nextWeek).toBeNull();
  });

  test('前の週・次の週は範囲の端に寄せる', async () => {
    await insert({ id: 'a', type: 'Pee', at: '2026-10-28T09:00' }); // 水曜
    const t = await timeline(db.sql, 1, '2026-11-04', [], now);
    expect(t.prevWeek).toBe('2026-10-28');
    expect(t.nextWeek).toBe('2026-11-11');
    const t2 = await timeline(db.sql, 1, '2026-11-07', [], now);
    expect(t2.nextWeek).toBe('2026-11-12'); // 今日を超えるので今日
    const t3 = await timeline(db.sql, 1, '2026-11-02', [], now);
    expect(t3.prevWeek).toBe('2026-10-28'); // 前の週の途中がいちばん古い日
  });

  test('いちばん古い日は健康記録も見る', async () => {
    await insert({ id: 'a', type: 'Pee', at: '2026-11-10T09:00' });
    await med(null, '2026-11-03');
    expect((await timeline(db.sql, 1, '2026-11-10', [], now)).oldestDay).toBe('2026-11-03');
  });

  test('分類の絞り込み：複数・other・health だけ', async () => {
    await insert(
      { id: 'a', type: 'Pee', at: '2026-11-11T09:00' },
      { id: 'b', type: 'Sleep', at: '2026-11-11T10:00' },
      { id: 'c', type: 'Bath', at: '2026-11-11T11:00' },
      { id: 'd', type: 'Custom1', at: '2026-11-11T12:00' },
    );
    await visit('2026-11-11');
    const ids = async (kinds: Parameters<typeof timeline>[3]) => {
      const t = await timeline(db.sql, 1, '2026-11-11', kinds, now);
      return [...t.health.map((h) => h.kind), ...t.events.map((e) => e.eventId)];
    };
    expect(await ids([])).toEqual(['visit', 'a', 'b', 'c', 'd']);
    expect(await ids(['diaper', 'sleep'])).toEqual(['a', 'b']);
    expect(await ids(['other'])).toEqual(['c', 'd']);
    expect(await ids(['health'])).toEqual(['visit']);
    expect(await ids(['health', 'diaper'])).toEqual(['visit', 'a']);
  });

  test('記録が無い子ども', async () => {
    const t = await timeline(db.sql, 1, '2026-11-12', [], now);
    expect(t.oldestDay).toBeNull();
    expect(t.week.every((w) => !w.inRange)).toBe(true);
    expect([t.prevDay, t.nextDay, t.prevWeek, t.nextWeek]).toEqual([null, null, null, null]);
  });
});
