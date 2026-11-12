// 確認カードのデータ（docs/design.md 6.7.5）。チャットと確認待ちの一覧で使う
import type postgres from 'postgres';
import { rowToValues } from './form.ts';
import { KINDS, refFields, type Field, type Kind } from './kinds.ts';
import { displayValue, getRecord, refLabelsFor, refOptions, type RefOption } from './read.ts';
import type { PendingRow } from './pending.ts';

export type CardRow = { label: string; value: string; before?: string };

export type PendingCard = {
  id: number;
  kind: Kind;
  kindLabel: string;
  action: 'create' | 'update';
  status: PendingRow['status'];
  edited: boolean;
  childName: string;
  rows: CardRow[];
  reason: string | null;
  // 修正のフォーム用
  fields: readonly Field[];
  values: Record<string, string>;
  refs: Record<string, RefOption[]>;
  recordId: number | null; // 保存した記録（create は確定後）、訂正の対象
};

export async function pendingCard(sql: postgres.Sql, p: PendingRow): Promise<PendingCard> {
  const def = KINDS[p.kind];
  const [child] = await sql<{ name: string }[]>`select display_name as name from piyolog.children where id = ${p.child_id}`;
  const current = p.action === 'update' ? await getRecord(sql, p.kind, Number(p.record_id)) : null;
  const proposed = { ...(current ?? {}), ...p.payload };
  // 保存したあとは、保存した版（修正したならその値）と、その前の版を出す
  const [saved] =
    p.status === 'confirmed'
      ? await sql<{ data: Record<string, unknown>; before: Record<string, unknown> | null }[]>`
          select r.data, prev.data as before from health.record_revisions r
          left join health.record_revisions prev
            on prev.record_type = r.record_type and prev.record_id = r.record_id and prev.version = r.version - 1
          where r.pending_id = ${p.id} and r.record_type = ${def.table} and r.record_id = ${p.resolved_record_id}
        `
      : [];
  const after = saved?.data ?? (p.action === 'create' ? p.payload : proposed);
  const before = saved ? saved.before : current;
  const refs = await refLabelsFor(sql, p.kind, [after, ...(before ? [before] : [])]);
  const show = (f: Field, v: unknown) => displayValue(f, v, refs.get(f.key));
  const has = (v: unknown) => v !== null && v !== undefined;
  const rows: CardRow[] =
    p.action === 'create'
      ? def.fields.filter((f) => has(after[f.key])).map((f) => ({ label: f.label, value: show(f, after[f.key]) }))
      : def.fields
          .filter((f) => (saved ? JSON.stringify(before?.[f.key] ?? null) !== JSON.stringify(after[f.key] ?? null) : f.key in p.payload))
          .map((f) => ({ label: f.label, before: show(f, before?.[f.key]), value: show(f, after[f.key]) }));
  return {
    id: Number(p.id),
    kind: p.kind,
    kindLabel: def.label,
    action: p.action,
    status: p.status,
    edited: p.edited,
    childName: child?.name ?? '',
    rows,
    reason: p.reason,
    fields: def.fields,
    values: rowToValues(p.kind, proposed),
    refs: Object.fromEntries(
      await Promise.all(refFields(p.kind).map(async (f) => [f.key, await refOptions(sql, f.ref!, p.child_id)] as const)),
    ),
    recordId: p.resolved_record_id !== null ? Number(p.resolved_record_id) : p.record_id !== null ? Number(p.record_id) : null,
  };
}

export async function getPendingCard(sql: postgres.Sql, id: number): Promise<PendingCard | null> {
  const [p] = await sql<PendingRow[]>`select * from app.pending_records where id = ${id}`;
  return p ? pendingCard(sql, p) : null;
}

// 確認待ちの一覧（夫婦で共有。古い順）
export async function listPendingCards(sql: postgres.Sql): Promise<PendingCard[]> {
  const rows = await sql<PendingRow[]>`select * from app.pending_records where status = 'pending' order by created_at, id`;
  return Promise.all(rows.map((p) => pendingCard(sql, p)));
}

export async function pendingCount(sql: postgres.Sql): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from app.pending_records where status = 'pending'`;
  return r?.n ?? 0;
}

// 保存した会話を開いたとき、tool_use の id からカードを引く
export async function cardsForConversation(sql: postgres.Sql, conversationId: number): Promise<Map<string, PendingCard>> {
  const rows = await sql<PendingRow[]>`select * from app.pending_records where conversation_id = ${conversationId} order by id`;
  return new Map(await Promise.all(rows.map(async (p) => [p.tool_use_id, await pendingCard(sql, p)] as const)));
}
