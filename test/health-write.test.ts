import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  createRecord,
  deleteRecord,
  InvalidRecord,
  recordHistory,
  RecordNotFound,
  updateRecord,
  VersionConflict,
} from '../src/lib/server/domain/health/write.ts';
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

const revisions = (table: string, id: number) =>
  db.sql<{ version: number; op: string; changed_by: number }[]>`
    select version, op, changed_by from health.record_revisions where record_type = ${table} and record_id = ${id} order by version
  `;

describe('作成・訂正・削除', () => {
  test('版ごとに履歴が1行ずつ増え、変更者が残る', async () => {
    const row = await createRecord(db.sql, {
      kind: 'condition',
      childId: 1,
      data: { name: ' 突発性発疹 ', onset_date: '2026-10-01', certainty: 'suspected', notes: '  ' },
      by: 1,
      source: 'manual',
    });
    expect(row).toMatchObject({ name: '突発性発疹', onset_date: '2026-10-01', notes: null, status: null, version: 1, recorded_by: 1 });

    const updated = await updateRecord(db.sql, {
      kind: 'condition',
      id: row.id,
      expectedVersion: 1,
      changes: { status: 'resolved', resolved_date: '2026-10-05' },
      by: 2,
      reason: '治った',
    });
    expect(updated).toMatchObject({ name: '突発性発疹', status: 'resolved', version: 2, recorded_by: 1 });

    const deleted = await deleteRecord(db.sql, { kind: 'condition', id: row.id, expectedVersion: 2, by: 1 });
    expect(deleted.version).toBe(3);
    expect(deleted.deleted_at).not.toBeNull();

    expect(await revisions('conditions', row.id)).toEqual([
      { version: 1, op: 'create', changed_by: 1 },
      { version: 2, op: 'update', changed_by: 2 },
      { version: 3, op: 'delete', changed_by: 1 },
    ]);
    const history = await recordHistory(db.sql, 'condition', row.id);
    expect(history.map((h) => [h.changedBy, h.reason])).toEqual([
      ['パパ', null],
      ['ママ', '治った'],
      ['パパ', null],
    ]);
    expect(history[1]!.data).toMatchObject({ status: 'resolved', version: 2 });
  });

  test('古い版での訂正は VersionConflict で、本テーブルも履歴も変わらない', async () => {
    const row = await createRecord(db.sql, { kind: 'medication', childId: 1, data: { name: 'カロナール' }, by: 1, source: 'chat' });
    await updateRecord(db.sql, { kind: 'medication', id: row.id, expectedVersion: 1, changes: { dosage_note: '頓服' }, by: 2 });
    await expect(
      updateRecord(db.sql, { kind: 'medication', id: row.id, expectedVersion: 1, changes: { dosage_note: '1日3回' }, by: 1 }),
    ).rejects.toBeInstanceOf(VersionConflict);
    await expect(deleteRecord(db.sql, { kind: 'medication', id: row.id, expectedVersion: 1, by: 1 })).rejects.toBeInstanceOf(
      VersionConflict,
    );
    const [cur] = await db.sql`select dosage_note, version, deleted_at from health.medications where id = ${row.id}`;
    expect(cur).toEqual({ dosage_note: '頓服', version: 2, deleted_at: null });
    expect(await revisions('medications', row.id)).toHaveLength(2);
  });

  test('削除した記録と無い記録は訂正できない', async () => {
    const row = await createRecord(db.sql, { kind: 'note', childId: 1, data: { body: 'x' }, by: 1, source: 'manual' });
    await deleteRecord(db.sql, { kind: 'note', id: row.id, expectedVersion: 1, by: 1 });
    await expect(
      updateRecord(db.sql, { kind: 'note', id: row.id, expectedVersion: 2, changes: { body: 'y' }, by: 1 }),
    ).rejects.toBeInstanceOf(RecordNotFound);
    await expect(
      updateRecord(db.sql, { kind: 'note', id: 99999, expectedVersion: 1, changes: { body: 'y' }, by: 1 }),
    ).rejects.toBeInstanceOf(RecordNotFound);
  });

  test('タグ・回数・参照を保存できる（フォームの文字列からも）', async () => {
    const note = await createRecord(db.sql, {
      kind: 'note',
      childId: 1,
      data: { body: '保育園の連絡', tags: '保育園、 熱,保育園', note_date: '2026-11-01' },
      by: 1,
      source: 'manual',
    });
    expect(note.tags).toEqual(['保育園', '熱']);
    const vac = await createRecord(db.sql, {
      kind: 'vaccination',
      childId: 1,
      data: { vaccine_name: 'ヒブ', vaccinated_on: '2026-09-01', dose_number: '2' },
      by: 1,
      source: 'manual',
    });
    expect(vac.dose_number).toBe(2);
    const visit = await createRecord(db.sql, { kind: 'visit', childId: 1, data: { visit_date: '2026-11-03', facility: '小児科' }, by: 1, source: 'chat' });
    const med = await createRecord(db.sql, { kind: 'medication', childId: 1, data: { name: 'ムコダイン', visit_id: String(visit.id) }, by: 1, source: 'chat' });
    expect(med.visit_id).toBe(visit.id);
  });
});

describe('検証', () => {
  const bad = async (kind: Parameters<typeof createRecord>[1]['kind'], data: unknown, childId = 1) => {
    const e = await createRecord(db.sql, { kind, childId, data, by: 1, source: 'manual' }).catch((x) => x);
    expect(e).toBeInstanceOf(InvalidRecord);
    return (e as InvalidRecord).issues;
  };

  test('必須の項目・日付・選択肢・知らない項目を拒む', async () => {
    await bad('condition', { onset_date: '2026-10-01' });
    await bad('condition', { name: '  ' });
    expect((await bad('visit', { visit_date: '2026-02-30' }))[0]).toContain('受診日');
    await bad('allergy', { target: '卵', certainty: 'maybe' });
    await bad('note', { body: 'x', secret: 1 });
    await bad('note', { body: 'x'.repeat(2001) });
  });

  test('訂正で必須の項目を空にできず、変更が無ければ拒む', async () => {
    const row = await createRecord(db.sql, { kind: 'allergy', childId: 1, data: { target: '卵' }, by: 1, source: 'manual' });
    for (const changes of [{ target: '' }, {}]) {
      await expect(
        updateRecord(db.sql, { kind: 'allergy', id: row.id, expectedVersion: 1, changes, by: 1 }),
      ).rejects.toBeInstanceOf(InvalidRecord);
    }
  });

  test('別の子どもの記録・削除した記録は参照できず、無い子どもには記録できない', async () => {
    const other = await createRecord(db.sql, { kind: 'visit', childId: 2, data: { visit_date: '2026-11-01' }, by: 1, source: 'manual' });
    await bad('medication', { name: 'x', visit_id: other.id });
    const mine = await createRecord(db.sql, { kind: 'visit', childId: 1, data: { visit_date: '2026-11-01' }, by: 1, source: 'manual' });
    await deleteRecord(db.sql, { kind: 'visit', id: mine.id, expectedVersion: 1, by: 1 });
    await bad('medication', { name: 'x', visit_id: mine.id });
    await bad('note', { body: 'x' }, 99);
  });
});

class Rollback extends Error {}
async function allowed(statement: string): Promise<boolean> {
  try {
    await db.sql.begin(async (tx) => {
      await tx.unsafe('set local role portal');
      await tx.unsafe(statement);
      throw new Rollback();
    });
  } catch (e) {
    if (e instanceof Rollback) return true;
    if ((e as { code?: string }).code === '42501') return false;
    throw e;
  }
  return true;
}

describe('portal の権限', () => {
  test('健康記録は読み書きできるが、物理削除できない', async () => {
    for (const t of ['conditions', 'visits', 'medications', 'allergies', 'vaccinations', 'notes']) {
      expect(await allowed(`select * from health.${t}`)).toBe(true);
      expect(await allowed(`update health.${t} set version = version`)).toBe(true);
      expect(await allowed(`delete from health.${t}`)).toBe(false);
    }
  });

  test('訂正の履歴は追記だけ', async () => {
    expect(await allowed('select * from health.record_revisions')).toBe(true);
    expect(
      await allowed(`insert into health.record_revisions (record_type, record_id, version, data, op, changed_by)
        values ('notes', 1, 99, '{}', 'update', 1)`),
    ).toBe(true);
    expect(await allowed(`update health.record_revisions set reason = 'x'`)).toBe(false);
    expect(await allowed('delete from health.record_revisions')).toBe(false);
  });

  test('portal の接続でドメイン関数が動く', async () => {
    const portal = postgres(db.url, { max: 1, onnotice: () => {}, connection: { role: 'portal' } });
    try {
      const [who] = await portal<{ r: string }[]>`select current_user as r`;
      expect(who!.r).toBe('portal');
      const row = await createRecord(portal, { kind: 'note', childId: 1, data: { body: 'portal' }, by: 1, source: 'manual' });
      await updateRecord(portal, { kind: 'note', id: row.id, expectedVersion: 1, changes: { body: 'portal2' }, by: 2 });
      await deleteRecord(portal, { kind: 'note', id: row.id, expectedVersion: 2, by: 2 });
      expect(await recordHistory(portal, 'note', row.id)).toHaveLength(3);
    } finally {
      await portal.end();
    }
  });
});
