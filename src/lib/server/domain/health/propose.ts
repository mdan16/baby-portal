// 記録の提案のツール（docs/design.md 6.7.5）。確認待ち（app.pending_records）に入れるだけで、記録は書かない
import type postgres from 'postgres';
import { z } from 'zod';
import { ToolInputError, type ToolOutcome } from '../read/tools.ts';
import { createSchema, KIND_NAMES, KINDS, updateSchema, type Field, type Kind } from './kinds.ts';
import { getRecord } from './read.ts';
import { InvalidRecord, parse } from './write.ts';

export type ProposeContext = {
  sql: postgres.TransactionSql; // assistant と tool_result の保存と同じトランザクション
  conversationId: number;
  toolUseId: string;
};

export type ProposeTool = {
  name: string;
  description: string;
  input: z.ZodType; // JSON Schema 用（値の検証は 6.7.1 のスキーマで行う）
  progress: string;
  run: (ctx: ProposeContext, input: never) => Promise<unknown>;
};

const PROGRESS = '記録の内容をまとめています';

// ツールの入力の JSON Schema 用。検証用のスキーマは変換を含むので JSON Schema にできない
function inputField(f: Field): z.ZodType {
  const base = (() => {
    switch (f.type) {
      case 'text':
      case 'longtext':
        return z.string().describe(f.label);
      case 'date':
        return z.string().describe(`${f.label}（JST の日付、YYYY-MM-DD）`);
      case 'int':
        return z.number().int().describe(f.label);
      case 'enum':
        return z
          .enum(f.options!.map((o) => o.value) as [string, ...string[]])
          .describe(`${f.label}（${f.options!.map((o) => `${o.value}=${o.label}`).join('、')}）`);
      case 'tags':
        return z.array(z.string()).describe(f.label);
      case 'ref':
        return z.number().int().describe(`${f.label}（get_health_profile の ${KINDS[f.ref!].label}の id）`);
    }
  })();
  return f.required ? base : base.optional();
}

async function resolveChild(sql: postgres.TransactionSql, name: string | undefined): Promise<number> {
  const children = await sql<{ id: number; name: string }[]>`select id, display_name as name from piyolog.children order by id`;
  if (name === undefined) {
    if (children.length === 1) return children[0]!.id;
    throw new ToolInputError(`子どもが${children.length}人います。child に表示名（${children.map((c) => c.name).join('・')}）を指定してください`);
  }
  const hit = children.find((c) => c.name === name);
  if (!hit) throw new ToolInputError(`子ども「${name}」が見つかりません（${children.map((c) => c.name).join('・')}）`);
  return hit.id;
}

function validate(schema: z.ZodType, v: unknown): Record<string, unknown> {
  try {
    return parse(schema, v);
  } catch (e) {
    if (e instanceof InvalidRecord) throw new ToolInputError(`入力が正しくありません：${e.issues.join('、')}`);
    throw e;
  }
}

async function insertPending(
  ctx: ProposeContext,
  p: { kind: Kind; action: 'create' | 'update'; childId: number; recordId?: number; expectedVersion?: number; payload: object; reason?: string | null },
) {
  const [row] = await ctx.sql<{ id: number }[]>`
    insert into app.pending_records (conversation_id, tool_use_id, kind, action, child_id, record_id, expected_version, payload, reason)
    values (${ctx.conversationId}, ${ctx.toolUseId}, ${p.kind}, ${p.action}, ${p.childId}, ${p.recordId ?? null},
            ${p.expectedVersion ?? null}, ${ctx.sql.json(p.payload as postgres.JSONValue)}, ${p.reason ?? null})
    returning id
  `;
  return {
    pending_id: Number(row!.id),
    status: 'awaiting_user_confirmation',
    note: 'まだ保存されていません。ユーザーが画面の確認カードで「保存」を押すと保存されます。',
  };
}

const createTool = (kind: Kind): ProposeTool => {
  const def = KINDS[kind];
  return {
    name: `propose_${kind}`,
    description: `${def.label}の記録を新しく作ることを提案する。ユーザーが確認カードで保存するまで保存されない。ユーザーが言ったことだけを入れ、言われていない項目は省略する。`,
    input: z.object({
      child: z.string().optional().describe('子どもの表示名（子どもが1人なら省略できる）'),
      ...Object.fromEntries(def.fields.map((f) => [f.key, inputField(f)])),
    }),
    progress: PROGRESS,
    run: async (ctx, input: Record<string, unknown>) => {
      const { child, ...values } = input;
      const childId = await resolveChild(ctx.sql, child as string | undefined);
      const payload = validate(createSchema(kind), values);
      return insertPending(ctx, { kind, action: 'create', childId, payload });
    },
  };
};

const correctionTool: ProposeTool = {
  name: 'propose_correction',
  description:
    '既存の健康記録の訂正（状態の変更を含む）を提案する。先に get_health_profile か search_health で id と version を確かめる。changes には変える項目だけを入れる。ユーザーが確認カードで保存するまで保存されない。',
  input: z.object({
    kind: z.enum(KIND_NAMES).describe('記録の種類'),
    id: z.number().int().describe('記録の id'),
    version: z.number().int().describe('記録の version（調べたときの値）'),
    changes: z.record(z.string(), z.unknown()).describe('変える項目と新しい値（項目のキーは propose_<kind> と同じ。消すときは null）'),
    reason: z.string().optional().describe('訂正の理由（ユーザーが言ったとき）'),
  }),
  progress: PROGRESS,
  run: async (ctx, input: { kind: Kind; id: number; version: number; changes: Record<string, unknown>; reason?: string }) => {
    const row = await getRecord(ctx.sql, input.kind, input.id);
    if (!row || row.deleted_at) throw new ToolInputError(`${KINDS[input.kind].label}の記録 id=${input.id} はありません`);
    if (row.version !== input.version) {
      throw new ToolInputError(`記録が変わっています（今の version は ${row.version}）。もう一度調べてから提案してください`);
    }
    const payload = validate(updateSchema(input.kind), input.changes);
    return insertPending(ctx, {
      kind: input.kind,
      action: 'update',
      childId: row.child_id,
      recordId: row.id,
      expectedVersion: row.version,
      payload,
      reason: input.reason?.trim().slice(0, 200) || null,
    });
  },
};

export const PROPOSE_TOOLS: ProposeTool[] = [...KIND_NAMES.map(createTool), correctionTool];

export function isProposeTool(name: string): boolean {
  return PROPOSE_TOOLS.some((t) => t.name === name);
}

export async function runProposeTool(ctx: ProposeContext, name: string, input: unknown): Promise<ToolOutcome> {
  const tool = PROPOSE_TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, error: `不明なツール：${name}` };
  const parsed = tool.input.safeParse(input);
  if (!parsed.success) return { ok: false, error: `入力が正しくありません：${z.prettifyError(parsed.error)}` };
  try {
    // 失敗しても会話の保存は続けたいので、セーブポイントの中で動かす
    return { ok: true, result: await ctx.sql.savepoint((sp) => tool.run({ ...ctx, sql: sp }, parsed.data as never)) };
  } catch (e) {
    if (e instanceof ToolInputError) return { ok: false, error: e.message };
    throw e;
  }
}
