// 会話の保存（docs/design.md 6.0.1）。会話は各自のもので、メッセージは追記だけ
import type Anthropic from '@anthropic-ai/sdk';
import type postgres from 'postgres';
import type { Tier } from './router.ts';

type Sql = postgres.Sql | postgres.TransactionSql;
type Json = postgres.JSONValue;

export type Conversation = { id: number; title: string; modelTier: Tier };

export class ConversationNotFound extends Error {}

export async function createConversation(sql: Sql, userId: number, title: string, tier: Tier, now: Date): Promise<Conversation> {
  const [row] = await sql<{ id: number }[]>`
    insert into app.conversations (user_id, title, model_tier, created_at, updated_at)
    values (${userId}, ${title}, ${tier}, ${now}, ${now}) returning id
  `;
  return { id: Number(row!.id), title, modelTier: tier };
}

// 他人の会話は見つからないものとして扱う
export async function getConversation(sql: Sql, userId: number, id: number): Promise<Conversation> {
  const [row] = await sql<{ id: string; title: string; model_tier: Tier }[]>`
    select id, title, model_tier from app.conversations where id = ${id} and user_id = ${userId}
  `;
  if (!row) throw new ConversationNotFound();
  return { id: Number(row.id), title: row.title, modelTier: row.model_tier };
}

export async function listConversations(sql: Sql, userId: number, limit = 50) {
  const rows = await sql<{ id: string; title: string; updated_at: Date }[]>`
    select id, title, updated_at from app.conversations where user_id = ${userId} order by updated_at desc limit ${limit}
  `;
  return rows.map((r) => ({ id: Number(r.id), title: r.title, updatedAt: r.updated_at }));
}

export async function setTier(sql: Sql, id: number, tier: Tier, now: Date) {
  await sql`update app.conversations set model_tier = ${tier}, updated_at = ${now} where id = ${id}`;
}

// event：確認カードの結果の知らせ（6.7.5）。Claude には次の発言に付けて送る
export type StoredMessage = {
  seq: number;
  role: 'user' | 'assistant' | 'event';
  content: Anthropic.Beta.BetaContentBlockParam[];
  model: string | null;
};

type ApiMessage = { role: 'user' | 'assistant'; content: Anthropic.Beta.BetaContentBlockParam[] };

// Claude に送る履歴。event は、それより後の最初の「発言」（tool_result ではない user）の先頭に入れる。
// 並びは保存した順のままなので、前に送った部分は変わらない（キャッシュと thinking のため）
export function toApiMessages(messages: StoredMessage[]): ApiMessage[] {
  const out: ApiMessage[] = [];
  let events: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const m of messages) {
    if (m.role === 'event') {
      events.push(...m.content);
      continue;
    }
    const isUtterance = m.role === 'user' && m.content.some((b) => b.type === 'text');
    if (isUtterance && events.length > 0) {
      out.push({ role: 'user', content: [...events, ...m.content] });
      events = [];
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

export async function loadMessages(sql: Sql, conversationId: number): Promise<StoredMessage[]> {
  return sql<StoredMessage[]>`
    select seq, role, content, model from app.messages where conversation_id = ${conversationId} order by seq
  `;
}

// 続きの番号で追記する（同じ会話への同時の書き込みは unique 制約で失敗する）
export async function appendMessages(
  sql: Sql,
  conversationId: number,
  items: { role: StoredMessage['role']; content: unknown; model?: string | null }[],
  now: Date,
) {
  const [last] = await sql<{ seq: number | null }[]>`
    select max(seq) as seq from app.messages where conversation_id = ${conversationId}
  `;
  let seq = (last?.seq ?? -1) + 1;
  for (const m of items) {
    await sql`
      insert into app.messages (conversation_id, seq, role, content, model, created_at)
      values (${conversationId}, ${seq++}, ${m.role}, ${sql.json(m.content as Json)}, ${m.model ?? null}, ${now})
    `;
  }
  await sql`update app.conversations set updated_at = ${now} where id = ${conversationId}`;
}

export async function recordUsage(
  sql: Sql,
  r: {
    userId: number;
    conversationId: number;
    model: string;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    costUsd: number;
    at: Date;
  },
) {
  await sql`
    insert into app.api_usage (at, user_id, conversation_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd)
    values (${r.at}, ${r.userId}, ${r.conversationId}, ${r.model}, ${r.input}, ${r.output}, ${r.cacheRead}, ${r.cacheWrite}, ${r.costUsd})
  `;
}

export async function shareMemo(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ value: unknown }[]>`select value from app.settings where key = 'share_memo_with_ai'`;
  return row?.value === true;
}
