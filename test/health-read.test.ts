import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { changedFields, formValues, rowToValues } from '../src/lib/server/domain/health/form.ts';
import {
  getRecord,
  historyWithChanges,
  listRecords,
  refOptions,
  toListItem,
  refLabelsFor,
} from '../src/lib/server/domain/health/read.ts';
import { createRecord, deleteRecord, InvalidRecord, updateRecord } from '../src/lib/server/domain/health/write.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ'), ('mama', 'ママ')`;
  await db.sql`insert into piyolog.children (slug, display_name) values ('a', 'あ'), ('b', 'い')`;
});
afterAll(async () => {
  await db.drop();
});

const visit = (childId: number, visit_date: string, facility?: string) =>
  createRecord(db.sql, { kind: 'visit', childId, data: { visit_date, facility }, by: 1, source: 'manual' });

describe('一覧', () => {
  test('新しい順で、日付の無いものは最後、削除したものと別の子どもは出ない', async () => {
    const a = await createRecord(db.sql, { kind: 'note', childId: 1, data: { body: '日付なし' }, by: 1, source: 'manual' });
    const b = await createRecord(db.sql, { kind: 'note', childId: 1, data: { body: '古い', note_date: '2026-10-01' }, by: 1, source: 'manual' });
    const c = await createRecord(db.sql, { kind: 'note', childId: 1, data: { body: '新しい', note_date: '2026-11-01' }, by: 1, source: 'chat' });
    const d = await createRecord(db.sql, { kind: 'note', childId: 1, data: { body: '消す', note_date: '2026-11-05' }, by: 1, source: 'manual' });
    await createRecord(db.sql, { kind: 'note', childId: 2, data: { body: '別の子' }, by: 1, source: 'manual' });
    await deleteRecord(db.sql, { kind: 'note', id: d.id, expectedVersion: 1, by: 1 });

    const rows = await listRecords(db.sql, 'note', 1);
    expect(rows.map((r) => r.id)).toEqual([c.id, b.id, a.id]);
    const item = toListItem('note', rows[0]!, new Map());
    expect(item).toEqual({ id: c.id, title: '新しい', date: '2026-11-01', details: [], fromChat: true });
    // 削除済みも詳細では読める
    expect((await getRecord(db.sql, 'note', d.id))?.deleted_at).not.toBeNull();
  });

  test('参照の選択肢は同じ子どもの削除していない記録で、一覧に見出しが出る', async () => {
    const v1 = await visit(1, '2026-11-03', '小児科');
    const v2 = await visit(1, '2026-11-04', '耳鼻科');
    await visit(2, '2026-11-04', '別の子の病院');
    await deleteRecord(db.sql, { kind: 'visit', id: v2.id, expectedVersion: 1, by: 1 });
    expect(await refOptions(db.sql, 'visit', 1)).toEqual([{ id: v1.id, label: '小児科（2026-11-03）' }]);

    const med = await createRecord(db.sql, {
      kind: 'medication',
      childId: 1,
      data: { name: 'カロナール', start_date: '2026-11-03', visit_id: v1.id, dosage_note: '熱が38.5度以上のとき' },
      by: 1,
      source: 'manual',
    });
    const refs = await refLabelsFor(db.sql, 'medication', [med]);
    expect(toListItem('medication', med, refs).details).toEqual(['飲み方：熱が38.5度以上のとき', '処方された受診：小児科（2026-11-03）']);
  });
});

describe('訂正の履歴', () => {
  test('版ごとに、変更した人と、前の版から変わった項目を日本語で出す', async () => {
    const row = await createRecord(db.sql, {
      kind: 'condition',
      childId: 1,
      data: { name: '中耳炎', status: 'treating' },
      by: 1,
      source: 'chat',
    });
    await updateRecord(db.sql, {
      kind: 'condition',
      id: row.id,
      expectedVersion: 1,
      changes: { status: 'resolved', resolved_date: '2026-11-10' },
      by: 2,
      reason: '完治',
    });
    await deleteRecord(db.sql, { kind: 'condition', id: row.id, expectedVersion: 2, by: 1 });
    const h = await historyWithChanges(db.sql, 'condition', row.id);
    expect(h.map((x) => [x.op, x.changedBy, x.reason])).toEqual([
      ['create', 'パパ', null],
      ['update', 'ママ', '完治'],
      ['delete', 'パパ', null],
    ]);
    expect(h[1]!.changes).toEqual([
      { label: '状態', from: '治療中', to: '治った' },
      { label: '治った日', from: '—', to: '2026-11-10' },
    ]);
    expect(h[2]!.changes).toEqual([]);
  });
});

describe('フォーム', () => {
  test('値の取り出しと、今の値の文字列化', () => {
    const fd = new FormData();
    fd.set('body', 'x');
    fd.set('tags', '熱、保育園');
    expect(formValues('note', fd)).toEqual({ body: 'x', note_date: '', tags: '熱、保育園' });
    expect(rowToValues('note', { body: 'x', note_date: null, tags: ['熱', '保育園'] })).toEqual({
      body: 'x',
      note_date: '',
      tags: '熱、保育園',
    });
  });

  test('変わった項目だけを返し、空にした項目は NULL にする', () => {
    const current = { name: '中耳炎', onset_date: '2026-11-01', status: 'treating', certainty: null, resolved_date: null, notes: 'x' };
    const values = rowToValues('condition', current);
    expect(changedFields('condition', current, values)).toEqual({});
    expect(changedFields('condition', current, { ...values, status: 'resolved', notes: ' ' })).toEqual({
      status: 'resolved',
      notes: null,
    });
    expect(() => changedFields('condition', current, { ...values, name: '' })).toThrow(InvalidRecord);
  });

  test('項目ごとの理由を日本語で返す', async () => {
    const e = await createRecord(db.sql, {
      kind: 'vaccination',
      childId: 1,
      data: { vaccine_name: '', vaccinated_on: '2026-13-01', dose_number: '0' },
      by: 1,
      source: 'manual',
    }).catch((x) => x as InvalidRecord);
    expect(e.byField).toEqual({
      vaccinated_on: '接種日は YYYY-MM-DD の日付で指定してください',
      vaccine_name: 'ワクチンを入力してください',
      dose_number: expect.stringContaining('何回目'),
    });
    const e2 = await createRecord(db.sql, {
      kind: 'condition',
      childId: 1,
      data: { name: 'x', status: 'unknown' },
      by: 1,
      source: 'manual',
    }).catch((x) => x as InvalidRecord);
    expect((e2 as InvalidRecord).byField.status).toBe('状態は治療中・経過観察・治ったから選んでください');
  });
});
