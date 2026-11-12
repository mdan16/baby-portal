// 健康記録の読み取り（docs/design.md 6.7.2）。行は jsonb で読む（date は YYYY-MM-DD の文字列のまま）
import type postgres from 'postgres';
import { KINDS, type Field, type Kind } from './kinds.ts';
import { recordHistory, type RecordRow } from './write.ts';

export type Child = { id: number; displayName: string };
export type RefOption = { id: number; label: string };
export type Change = { label: string; from: string; to: string };
export type HistoryEntry = {
  version: number;
  op: 'create' | 'update' | 'delete';
  changedBy: string;
  changedAt: Date;
  reason: string | null;
  changes: Change[];
};

const table = (sql: postgres.Sql, kind: Kind) => sql(`health.${KINDS[kind].table}`);

export async function listChildren(sql: postgres.Sql): Promise<Child[]> {
  return sql<Child[]>`select id, display_name as "displayName" from piyolog.children order by id`;
}

export async function listRecords(sql: postgres.Sql, kind: Kind, childId: number): Promise<RecordRow[]> {
  const rows = await sql<{ row: RecordRow }[]>`
    select to_jsonb(t) as row from ${table(sql, kind)} t
    where child_id = ${childId} and deleted_at is null
    order by ${sql(KINDS[kind].orderBy)} desc nulls last, id desc
  `;
  return rows.map((r) => r.row);
}

// 削除済みも返す（詳細で「削除済み」と履歴を出すため）
export async function getRecord(sql: postgres.Sql, kind: Kind, id: number): Promise<RecordRow | null> {
  const [r] = await sql<{ row: RecordRow }[]>`select to_jsonb(t) as row from ${table(sql, kind)} t where id = ${id}`;
  return r?.row ?? null;
}

export function recordLabel(kind: Kind, row: Record<string, unknown>): string {
  const def = KINDS[kind];
  const title = String(row[def.title] ?? '') || def.label;
  const short = title.length > 30 ? `${title.slice(0, 30)}…` : title;
  const date = row[def.orderBy];
  return date ? `${short}（${date}）` : short;
}

export async function refOptions(sql: postgres.Sql, kind: Kind, childId: number): Promise<RefOption[]> {
  return (await listRecords(sql, kind, childId)).map((r) => ({ id: r.id, label: recordLabel(kind, r) }));
}

// 参照の見出し（削除済みも含めて引く）
async function refLabels(sql: postgres.Sql, kind: Kind, ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const rows = await sql<{ row: RecordRow }[]>`select to_jsonb(t) as row from ${table(sql, kind)} t where id = any(${ids})`;
  return new Map(rows.map((r) => [r.row.id, recordLabel(kind, r.row)]));
}

export function displayValue(f: Field, v: unknown, refs?: Map<number, string>): string {
  if (v === null || v === undefined || (Array.isArray(v) && v.length === 0)) return '—';
  if (f.type === 'enum') return f.options!.find((o) => o.value === v)?.label ?? String(v);
  if (f.type === 'tags' && Array.isArray(v)) return v.join('、');
  if (f.type === 'ref') return refs?.get(v as number) ?? `#${v}`;
  return String(v);
}

// 参照の項目ごとに、行に出てくる id の見出しを引く
export async function refLabelsFor(sql: postgres.Sql, kind: Kind, rows: Record<string, unknown>[]) {
  const out = new Map<string, Map<number, string>>();
  for (const f of KINDS[kind].fields.filter((x) => x.type === 'ref')) {
    const ids = [...new Set(rows.map((r) => r[f.key]).filter((v): v is number => typeof v === 'number'))];
    out.set(f.key, await refLabels(sql, f.ref!, ids));
  }
  return out;
}

export async function historyWithChanges(sql: postgres.Sql, kind: Kind, id: number): Promise<HistoryEntry[]> {
  const revs = await recordHistory(sql, kind, id);
  const refs = await refLabelsFor(sql, kind, revs.map((r) => r.data));
  return revs.map((r, i) => {
    const prev = i > 0 ? revs[i - 1]!.data : null;
    const changes =
      r.op === 'delete'
        ? []
        : KINDS[kind].fields
            .filter((f) => JSON.stringify(prev?.[f.key] ?? null) !== JSON.stringify(r.data[f.key] ?? null))
            .map((f) => ({
              label: f.label,
              from: prev ? displayValue(f, prev[f.key], refs.get(f.key)) : '',
              to: displayValue(f, r.data[f.key], refs.get(f.key)),
            }));
    return { version: r.version, op: r.op, changedBy: r.changedBy, changedAt: r.changedAt, reason: r.reason, changes };
  });
}

export type ListItem = { id: number; title: string; date: string | null; details: string[]; fromChat: boolean };

// 一覧の1行：見出し・日付・値のある主な項目（見出しと日付以外。最大3つ）
export function toListItem(kind: Kind, row: RecordRow, refs: Map<string, Map<number, string>>): ListItem {
  const def = KINDS[kind];
  const details = def.fields
    .filter((f) => f.key !== def.title && f.key !== def.orderBy && row[f.key] !== null && row[f.key] !== undefined)
    .slice(0, 3)
    .map((f) => {
      const v = displayValue(f, row[f.key], refs.get(f.key));
      return `${f.label}：${v.length > 40 ? `${v.slice(0, 40)}…` : v}`;
    });
  return {
    id: row.id,
    title: String(row[def.title] ?? def.label),
    date: (row[def.orderBy] as string | null) ?? null,
    details,
    fromChat: row.source === 'chat',
  };
}
