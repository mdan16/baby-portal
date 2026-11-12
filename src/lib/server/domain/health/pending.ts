// 確認待ちの記録の確定と取り消し（docs/design.md 6.7.5）。夫婦のどちらでも行える
import type postgres from 'postgres';
import { appendMessages } from '../../chat/store.ts';
import { changedFields } from './form.ts';
import { KINDS, type Kind } from './kinds.ts';
import { getRecord, recordLabel } from './read.ts';
import { createRecord, InvalidRecord, RecordNotFound, updateRecord, type RecordRow } from './write.ts';

export class PendingNotFound extends Error {}
// 既に保存・取り消し済み
export class PendingResolved extends Error {}

export type PendingRow = {
  id: number;
  conversation_id: number;
  tool_use_id: string;
  kind: Kind;
  action: 'create' | 'update';
  child_id: number;
  record_id: number | null;
  expected_version: number | null;
  payload: Record<string, unknown>;
  reason: string | null;
  status: 'pending' | 'confirmed' | 'cancelled';
  edited: boolean;
  resolved_by: number | null;
  resolved_at: Date | null;
  resolved_record_id: number | null;
  created_at: Date;
};

type Tx = postgres.TransactionSql;

async function lockPending(tx: Tx, id: number): Promise<PendingRow> {
  const [p] = await tx<PendingRow[]>`select * from app.pending_records where id = ${id} for update`;
  if (!p) throw new PendingNotFound('確認待ちの記録が見つかりません');
  if (p.status !== 'pending') throw new PendingResolved(p.status === 'confirmed' ? '既に保存されています' : '既に取り消されています');
  return { ...p, id: Number(p.id), conversation_id: Number(p.conversation_id), record_id: p.record_id === null ? null : Number(p.record_id) };
}

// 次の発言で Claude に伝える知らせ（[システム] で始める）
export function eventText(p: Pick<PendingRow, 'kind' | 'action'>, outcome: 'confirmed' | 'edited' | 'cancelled', row?: RecordRow) {
  const what = `${KINDS[p.kind].label}${row ? `「${recordLabel(p.kind, row)}」の記録#${row.id}` : 'の記録'}`;
  const verb = p.action === 'create' ? '保存' : '訂正';
  const done = { confirmed: `を${verb}しました`, edited: `を修正して${verb}しました`, cancelled: `の${verb}を取り消しました` }[outcome];
  return `[システム] 確認カードで、${what}${done}`;
}

async function addEvent(tx: Tx, conversationId: number, text: string, now: Date) {
  await appendMessages(tx, conversationId, [{ role: 'event', content: [{ type: 'text', text }] }], now);
}

// values：画面で修正したときのフォームの全項目（文字列）
export async function confirmPending(
  sql: postgres.Sql,
  o: { id: number; by: number; values?: Record<string, string>; now: Date },
): Promise<{ pending: PendingRow; record: RecordRow }> {
  return sql.begin(async (tx) => {
    const p = await lockPending(tx, o.id);
    let record: RecordRow;
    if (p.action === 'create') {
      record = await createRecord(tx, {
        kind: p.kind,
        childId: p.child_id,
        data: o.values ?? p.payload,
        by: o.by,
        source: 'chat',
        pendingId: p.id,
      });
    } else {
      let changes: Record<string, unknown> = p.payload;
      if (o.values) {
        const current = await getRecord(tx, p.kind, p.record_id!);
        if (!current || current.deleted_at) throw new RecordNotFound('この記録は削除されています');
        changes = changedFields(p.kind, current, o.values);
        if (Object.keys(changes).length === 0) throw new InvalidRecord(['変更がありません']);
      }
      record = await updateRecord(tx, {
        kind: p.kind,
        id: p.record_id!,
        expectedVersion: p.expected_version!,
        changes,
        by: o.by,
        reason: p.reason,
        pendingId: p.id,
      });
    }
    const edited = o.values !== undefined;
    const [updated] = await tx<PendingRow[]>`
      update app.pending_records
      set status = 'confirmed', edited = ${edited}, resolved_by = ${o.by}, resolved_at = ${o.now}, resolved_record_id = ${record.id}
      where id = ${p.id} returning *
    `;
    await addEvent(tx, p.conversation_id, eventText(p, edited ? 'edited' : 'confirmed', record), o.now);
    return { pending: updated!, record };
  });
}

export async function cancelPending(sql: postgres.Sql, o: { id: number; by: number; now: Date }): Promise<PendingRow> {
  return sql.begin(async (tx) => {
    const p = await lockPending(tx, o.id);
    const [updated] = await tx<PendingRow[]>`
      update app.pending_records set status = 'cancelled', resolved_by = ${o.by}, resolved_at = ${o.now}
      where id = ${p.id} returning *
    `;
    await addEvent(tx, p.conversation_id, eventText(p, 'cancelled'), o.now);
    return updated!;
  });
}
