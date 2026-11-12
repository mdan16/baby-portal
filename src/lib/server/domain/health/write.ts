// 健康記録の作成・訂正・削除（docs/design.md 6.7.1）。本テーブルと record_revisions を1トランザクションで書く
import type postgres from 'postgres';
import type { z } from 'zod';
import { createSchema, KINDS, refFields, updateSchema, type Kind } from './kinds.ts';

export class InvalidRecord extends Error {
  // byField：項目ごとの理由（フォームで項目の横に出す）
  constructor(
    readonly issues: string[],
    readonly byField: Record<string, string> = {},
  ) {
    super(issues.join('、'));
  }
}
export class RecordNotFound extends Error {}
// 他の人が先に訂正・削除した
export class VersionConflict extends Error {}

export type Source = 'chat' | 'manual' | 'piyolog';
export type RecordRow = Record<string, unknown> & { id: number; version: number; child_id: number };

type Tx = postgres.TransactionSql;
export type Db = postgres.Sql | postgres.TransactionSql;

// トランザクションの中ならセーブポイントで、そうでなければ新しいトランザクションで動かす（6.7.5）
function inTx<T>(sql: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return ('savepoint' in sql ? sql.savepoint(fn) : sql.begin(fn)) as Promise<T>;
}

// 識別子は種類の定義からだけ作る
const table = (tx: Tx, kind: Kind) => tx(`health.${KINDS[kind].table}`);

export function parse(schema: z.ZodType, v: unknown): Record<string, unknown> {
  const r = schema.safeParse(v);
  if (!r.success) {
    const byField: Record<string, string> = {};
    for (const i of r.error.issues) if (typeof i.path[0] === 'string') byField[i.path[0]] ??= i.message;
    throw new InvalidRecord(
      r.error.issues.map((i) => i.message),
      byField,
    );
  }
  return r.data as Record<string, unknown>;
}

// 参照先は同じ子どもの、削除されていない記録だけ
async function checkRefs(tx: Tx, kind: Kind, childId: number, data: Record<string, unknown>) {
  for (const f of refFields(kind)) {
    const id = data[f.key];
    if (id === undefined || id === null) continue;
    const [hit] = await tx`
      select 1 from ${table(tx, f.ref!)} where id = ${id as number} and child_id = ${childId} and deleted_at is null
    `;
    if (!hit) throw new InvalidRecord([`${f.label}の記録が見つかりません`]);
  }
}

async function writeRevision(
  tx: Tx,
  o: { kind: Kind; row: RecordRow; op: 'create' | 'update' | 'delete'; by: number; reason?: string | null; pendingId?: number | null },
) {
  await tx`
    insert into health.record_revisions (record_type, record_id, version, data, op, changed_by, reason, pending_id)
    values (${KINDS[o.kind].table}, ${o.row.id}, ${o.row.version}, ${tx.json(o.row as postgres.JSONValue)}, ${o.op},
            ${o.by}, ${o.reason ?? null}, ${o.pendingId ?? null})
  `;
}

// 行を固定して版を確かめる
async function lockRow(tx: Tx, kind: Kind, id: number, expectedVersion: number) {
  const [cur] = await tx<{ child_id: number; version: number; deleted_at: Date | null }[]>`
    select child_id, version, deleted_at from ${table(tx, kind)} where id = ${id} for update
  `;
  if (!cur || cur.deleted_at) throw new RecordNotFound(`${KINDS[kind].label}の記録が見つかりません`);
  if (cur.version !== expectedVersion) throw new VersionConflict('ほかの人が先に変更しました。開き直してください');
  return cur;
}

export async function createRecord(
  sql: Db,
  o: { kind: Kind; childId: number; data: unknown; by: number; source: Source; pendingId?: number | null },
): Promise<RecordRow> {
  const data = parse(createSchema(o.kind), o.data);
  return inTx(sql, async (tx) => {
    const [child] = await tx`select 1 from piyolog.children where id = ${o.childId}`;
    if (!child) throw new InvalidRecord(['子どもが見つかりません']);
    await checkRefs(tx, o.kind, o.childId, data);
    // 行全体を jsonb で返す（date は YYYY-MM-DD の文字列のまま）
    const values = { ...data, child_id: o.childId, recorded_by: o.by, source: o.source };
    const [ret] = await tx<{ row: RecordRow }[]>`
      with ins as (insert into ${table(tx, o.kind)} ${tx(values as Record<string, postgres.SerializableParameter>)} returning *)
      select to_jsonb(ins) as row from ins
    `;
    await writeRevision(tx, { kind: o.kind, row: ret!.row, op: 'create', by: o.by, pendingId: o.pendingId });
    return ret!.row;
  });
}

export async function updateRecord(
  sql: Db,
  o: {
    kind: Kind;
    id: number;
    expectedVersion: number;
    changes: unknown;
    by: number;
    reason?: string | null;
    pendingId?: number | null;
  },
): Promise<RecordRow> {
  const changes = parse(updateSchema(o.kind), o.changes);
  return inTx(sql, async (tx) => {
    const cur = await lockRow(tx, o.kind, o.id, o.expectedVersion);
    await checkRefs(tx, o.kind, cur.child_id, changes);
    const [ret] = await tx<{ row: RecordRow }[]>`
      with upd as (
        update ${table(tx, o.kind)}
        set ${tx(changes as Record<string, postgres.SerializableParameter>)}, version = version + 1, updated_at = now()
        where id = ${o.id} returning *
      )
      select to_jsonb(upd) as row from upd
    `;
    await writeRevision(tx, { kind: o.kind, row: ret!.row, op: 'update', by: o.by, reason: o.reason, pendingId: o.pendingId });
    return ret!.row;
  });
}

// 論理削除。版を1つ進めて履歴に残す
export async function deleteRecord(
  sql: Db,
  o: { kind: Kind; id: number; expectedVersion: number; by: number; reason?: string | null },
): Promise<RecordRow> {
  return inTx(sql, async (tx) => {
    await lockRow(tx, o.kind, o.id, o.expectedVersion);
    const [ret] = await tx<{ row: RecordRow }[]>`
      with del as (
        update ${table(tx, o.kind)} set deleted_at = now(), version = version + 1, updated_at = now()
        where id = ${o.id} returning *
      )
      select to_jsonb(del) as row from del
    `;
    await writeRevision(tx, { kind: o.kind, row: ret!.row, op: 'delete', by: o.by, reason: o.reason });
    return ret!.row;
  });
}

export type Revision = {
  version: number;
  op: 'create' | 'update' | 'delete';
  data: Record<string, unknown>;
  changedBy: string;
  changedAt: Date;
  reason: string | null;
};

export async function recordHistory(sql: Db, kind: Kind, id: number): Promise<Revision[]> {
  return sql<Revision[]>`
    select r.version, r.op, r.data, u.display_name as "changedBy", r.changed_at as "changedAt", r.reason
    from health.record_revisions r join app.users u on u.id = r.changed_by
    where r.record_type = ${KINDS[kind].table} and r.record_id = ${id}
    order by r.version
  `;
}
