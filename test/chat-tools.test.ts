import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { READ_TOOLS, runReadTool, type ToolContext } from '../src/lib/server/domain/read/tools.ts';
import { createRecord, deleteRecord } from '../src/lib/server/domain/health/write.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
const now = new Date('2026-11-06T12:00:00+09:00');
const ctx = (shareMemo = false): ToolContext => ({ sql: db.sql, now, shareMemo });

type Ev = { id: string; type: string; jst: string; value?: number; unit?: string; left?: number; right?: number; memo?: string; deleted?: boolean };
async function insert(...evs: Ev[]) {
  for (const e of evs) {
    await db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, value_num, value_unit, left_sec, right_sec, memo, raw, first_seen_at, last_seen_at, deleted_at)
      values (1, ${e.id}, ${e.type}, ${e.jst + '+09:00'}, ${e.value ?? null}, ${e.unit ?? null}, ${e.left ?? null}, ${e.right ?? null},
              ${e.memo ?? null}, '{}', now(), now(), ${e.deleted ? new Date() : null})
    `;
  }
}

beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな')`;
  await db.sql`insert into piyolog.feed_state (child_id, url_issued_at, last_success_at) values (1, '2026-11-05', ${new Date(now.getTime() - 60_000)})`;
  await insert(
    { id: 'f1', type: 'Formula', jst: '2026-11-05T23:50', value: 100, unit: 'ml' },
    { id: 'f2', type: 'Formula', jst: '2026-11-06T03:00', value: 120, unit: 'ml', memo: '少し吐いた' },
    { id: 'b1', type: 'BreastFeeding', jst: '2026-11-06T06:00', left: 300, right: 240 },
    { id: 'p1', type: 'Pee', jst: '2026-11-06T06:05' },
    { id: 'x1', type: 'Pee', jst: '2026-11-06T07:00', deleted: true },
    { id: 's1', type: 'Sleep', jst: '2026-11-05T22:00' },
    { id: 'w1', type: 'WakeUp', jst: '2026-11-06T02:30' },
    { id: 'wt1', type: 'Weight', jst: '2026-10-01T10:00', value: 4.5234, unit: 'kg' },
    { id: 'wt2', type: 'Weight', jst: '2026-11-01T10:00', value: 5.1, unit: 'kg' },
    { id: 'm1', type: 'Memo', jst: '2026-11-04T10:00', memo: '100%_ふしぎ' },
  );
});
afterAll(async () => {
  await db.drop();
});

const run = async (name: string, input: unknown, share = false) => {
  const r = await runReadTool(ctx(share), name, input);
  if (!r.ok) throw new Error(r.error);
  return r.result as Record<string, any>;
};

describe('読み取りツール', () => {
  test('get_daily_summary：省略すると今日（JST）、前日も返す。記録の無い日は null', async () => {
    const r = await run('get_daily_summary', {});
    expect(r.date).toBe('2026-11-06');
    expect(r.children[0].child).toBe('はな');
    expect(r.children[0].day).toMatchObject({ feeding_count: 2, breast_count: 1, breast_min: 9, formula_ml: 120, pee_count: 1, sleep_min: 150 });
    expect(r.children[0].previous_day).toMatchObject({ feeding_count: 1, formula_ml: 100, sleep_min: 120 });
    expect((await run('get_daily_summary', { date: '2026-10-15' })).children[0].day).toBeNull();
  });

  test('get_sleep：時刻は JST、日ごとの合計', async () => {
    const r = await run('get_sleep', { from: '2026-11-05', to: '2026-11-06' });
    expect(r.children[0].sessions).toEqual([{ start: '2026-11-05T22:00+09:00', end: '2026-11-06T02:30+09:00', minutes: 270, status: 'closed' }]);
    expect(r.children[0].daily_minutes).toEqual([
      { date: '2026-11-05', minutes: 120 },
      { date: '2026-11-06', minutes: 150 },
    ]);
  });

  test('get_feeding：未入力は null、左右は分', async () => {
    const r = await run('get_feeding', { from: '2026-11-06', to: '2026-11-06' });
    expect(r.children[0].records).toEqual([
      { at: '2026-11-06T03:00+09:00', type: 'Formula', ml: 120, left_min: null, right_min: null },
      { at: '2026-11-06T06:00+09:00', type: 'BreastFeeding', ml: null, left_min: 5, right_min: 4 },
    ]);
  });

  test('get_growth：新しい順', async () => {
    const r = await run('get_growth', { metric: 'weight' });
    expect(r.children[0].values).toEqual([
      { at: '2026-11-01T10:00+09:00', value: 5.1, unit: 'kg' },
      { at: '2026-10-01T10:00+09:00', value: 4.5, unit: 'kg' },
    ]);
  });

  test('get_timeline：削除済みは返さず、types で絞れる。メモは設定が ON のときだけ', async () => {
    const off = await run('get_timeline', { from: '2026-11-06', to: '2026-11-06' });
    expect(off.children[0].records.map((r: any) => r.type)).toEqual(['WakeUp', 'Formula', 'BreastFeeding', 'Pee']);
    expect(JSON.stringify(off)).not.toContain('吐いた');
    const on = await run('get_timeline', { from: '2026-11-06', to: '2026-11-06', types: ['Formula'] }, true);
    expect(on.children[0].records).toEqual([{ at: '2026-11-06T03:00+09:00', type: 'Formula', value: 120, unit: 'ml', memo: '少し吐いた' }]);
  });

  test('search_memo：設定が OFF なら検索しない。% や _ はそのままの文字として探す', async () => {
    expect(await run('search_memo', { query: '吐' })).toHaveProperty('unavailable');
    expect((await run('search_memo', { query: '吐' }, true)).children[0].records).toEqual([
      { at: '2026-11-06T03:00+09:00', type: 'Formula', memo: '少し吐いた' },
    ]);
    expect((await run('search_memo', { query: '%_' }, true)).children[0].records.map((r: any) => r.type)).toEqual(['Memo']);
    expect((await run('search_memo', { query: '_' }, true)).children[0].records).toHaveLength(1);
  });

  test('get_feed_status：最終取得とアラート', async () => {
    const r = await run('get_feed_status', {});
    expect(r.children).toEqual([{ child: 'はな', last_success: '2026-11-06T11:59+09:00', url_expires_on: '2027-02-03', alerts: [] }]);
  });

  test('入力の誤りは Claude に返す（期間の上限・逆順・形式・不明なツール）', async () => {
    const err = async (name: string, input: unknown) => {
      const r = await runReadTool(ctx(), name, input);
      return r.ok ? 'ok' : r.error;
    };
    expect(await err('get_sleep', { from: '2026-10-01', to: '2026-11-06' })).toBe('期間は最大31日です');
    expect(await err('get_sleep', { from: '2026-11-06', to: '2026-11-05' })).toBe('from は to 以前の日付にしてください');
    expect(await err('get_sleep', { from: '11/5', to: '2026-11-06' })).toMatch(/入力が正しくありません/);
    expect(await err('get_growth', { metric: 'iq' })).toMatch(/入力が正しくありません/);
    expect(await err('nope', {})).toBe('不明なツール：nope');
    expect(await err('get_sleep', { from: '2026-10-07', to: '2026-11-06' })).toBe('ok'); // ちょうど31日
  });

  test('ツールの名前は重複せず、並びは固定', () => {
    const names = READ_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([
      'get_daily_summary',
      'get_sleep',
      'get_feeding',
      'get_growth',
      'get_timeline',
      'search_memo',
      'get_feed_status',
      'get_health_profile',
      'search_health',
    ]);
  });
});

describe('健康記録のツール', () => {
  beforeAll(async () => {
    await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ')`;
    await db.sql`insert into piyolog.children (slug, display_name) values ('second', 'そら')`;
    const add = (kind: Parameters<typeof createRecord>[1]['kind'], data: Record<string, unknown>, childId = 1) =>
      createRecord(db.sql, { kind, childId, data, by: 1, source: 'manual' });
    await add('condition', { name: '中耳炎', status: 'treating', onset_date: '2026-11-03' });
    await add('condition', { name: '突発性発疹', status: 'resolved', onset_date: '2026-09-01' });
    await add('allergy', { target: '卵白', certainty: 'suspected' });
    await add('medication', { name: 'アモキシシリン', start_date: '2026-11-03', end_date: '2026-11-09', dosage_note: '1日3回' });
    await add('medication', { name: '終わった薬', start_date: '2026-10-01', end_date: '2026-10-05' });
    await add('visit', { visit_date: '2026-11-03', facility: 'みどり小児科', diagnosis: '中耳炎' });
    await add('note', { body: '保育園は休む', tags: ['100%_熱'], note_date: '2026-11-04' });
    const gone = await add('note', { body: '中耳炎のメモ（削除）' });
    await deleteRecord(db.sql, { kind: 'note', id: gone.id, expectedVersion: 1, by: 1 });
    await add('condition', { name: '中耳炎（別の子）', status: 'treating' }, 2);
  });

  test('get_health_profile：区分ごとに、値のある項目と id・version を返す', async () => {
    const r = await run('get_health_profile', {});
    expect(r.today).toBe('2026-11-06');
    const hana = r.children[0];
    expect(hana.child).toBe('はな');
    expect(hana.current_conditions).toEqual([
      { kind: 'condition', id: 1, version: 1, name: '中耳炎', onset_date: '2026-11-03', status: 'treating' },
    ]);
    expect(hana.current_medications.map((m: any) => m.name)).toEqual(['アモキシシリン']);
    expect(hana.past_conditions.map((m: any) => m.name)).toEqual(['突発性発疹']);
    expect(hana.allergies).toEqual([{ kind: 'allergy', id: 1, version: 1, target: '卵白', certainty: 'suspected' }]);
    expect(hana.recent_visits[0]).toMatchObject({ kind: 'visit', facility: 'みどり小児科' });
    expect(r.children[1].current_conditions.map((m: any) => m.name)).toEqual(['中耳炎（別の子）']);
  });

  test('search_health：テキストとタグを検索し、削除済みは出ず、メモの設定が OFF でも返る', async () => {
    const r = await run('search_health', { query: '中耳炎' }, false);
    expect(r.children[0].records.map((x: any) => [x.kind, x.name ?? x.facility])).toEqual([
      ['condition', '中耳炎'],
      ['visit', 'みどり小児科'],
    ]);
    expect(r.children[1].records.map((x: any) => x.name)).toEqual(['中耳炎（別の子）']);
    const tag = await run('search_health', { query: '%_' });
    expect(tag.children[0].records.map((x: any) => x.body)).toEqual(['保育園は休む']);
    expect((await run('search_health', { query: '_' })).children[0].records).toHaveLength(1);
  });
});

