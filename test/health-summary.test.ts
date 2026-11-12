import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { getHome } from '../src/lib/server/domain/read/home.ts';
import { healthSummary } from '../src/lib/server/domain/health/summary.ts';
import { createRecord, deleteRecord } from '../src/lib/server/domain/health/write.ts';
import type { Kind } from '../src/lib/server/domain/health/kinds.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ')`;
  await db.sql`insert into piyolog.children (slug, display_name) values ('a', 'あ'), ('b', 'い')`;
});
afterAll(async () => {
  await db.drop();
});

const add = (kind: Kind, data: Record<string, unknown>, childId = 1) =>
  createRecord(db.sql, { kind, childId, data, by: 1, source: 'manual' });
const names = (rows: Record<string, unknown>[], key = 'name') => rows.map((r) => r[key]);

describe('受診用サマリー', () => {
  test('区分ごとの条件と並び', async () => {
    await add('condition', { name: '中耳炎', status: 'treating', onset_date: '2026-11-01' });
    await add('condition', { name: '湿疹', status: 'observing', onset_date: '2026-11-05' });
    await add('condition', { name: '突発性発疹', status: 'resolved', onset_date: '2026-09-01' });
    await add('condition', { name: '状態なし' });
    const gone = await add('condition', { name: '消した', status: 'treating' });
    await deleteRecord(db.sql, { kind: 'condition', id: gone.id, expectedVersion: 1, by: 1 });
    await add('condition', { name: '別の子', status: 'treating' }, 2);

    await add('medication', { name: '今日まで', start_date: '2026-11-01', end_date: '2026-11-10' });
    await add('medication', { name: '昨日まで', start_date: '2026-11-01', end_date: '2026-11-09' });
    await add('medication', { name: '明日から', start_date: '2026-11-11' });
    await add('medication', { name: '今日から', start_date: '2026-11-10' });
    await add('medication', { name: '期間なし' });

    await add('allergy', { target: '卵', confirmed_date: '2026-08-01' });
    await add('vaccination', { vaccine_name: 'ヒブ2', vaccinated_on: '2026-09-01' });
    await add('vaccination', { vaccine_name: 'ヒブ1', vaccinated_on: '2026-08-01' });
    for (let i = 1; i <= 6; i++) await add('visit', { visit_date: `2026-10-0${i}`, facility: `病院${i}` });

    const s = await healthSummary(db.sql, 1, '2026-11-10');
    expect(names(s.current)).toEqual(['湿疹', '中耳炎']);
    expect(names(s.past)).toEqual(['突発性発疹', '状態なし']);
    expect(names(s.medications)).toEqual(['今日から', '今日まで', '期間なし']);
    expect(names(s.allergies, 'target')).toEqual(['卵']);
    expect(names(s.vaccinations, 'vaccine_name')).toEqual(['ヒブ1', 'ヒブ2']);
    expect(names(s.visits, 'facility')).toEqual(['病院6', '病院5', '病院4', '病院3', '病院2']);
  });

  test('ホームの子どものデータに服薬中の薬が入る', async () => {
    // 2026-11-10 12:00 JST
    const home = await getHome(db.sql, new Date('2026-11-10T03:00:00Z'));
    expect(home.children[0]!.medications.map((m) => m.name)).toEqual(['今日から', '今日まで', '期間なし']);
    expect(home.children[1]!.medications).toEqual([]);
  });
});
