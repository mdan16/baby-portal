// 1回の発言を処理するループ（docs/design.md 6.0.3）
import type Anthropic from '@anthropic-ai/sdk';
import type { BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { z } from 'zod';
import type postgres from 'postgres';
import { isProposeTool, PROPOSE_TOOLS, runProposeTool } from '../domain/health/propose.ts';
import { READ_TOOLS, runReadTool } from '../domain/read/tools.ts';
import { jstIso } from '../domain/time.ts';
import { costUsd } from './pricing.ts';
import { SYSTEM_PROMPT } from './prompt.ts';
import { chooseTier, type Tier } from './router.ts';
import {
  appendMessages,
  createConversation,
  getConversation,
  loadMessages,
  recordUsage,
  setTier,
  shareMemo,
  toApiMessages,
} from './store.ts';

type Params = BetaMessageStreamParams;
type Message = Anthropic.Beta.Messages.BetaMessage;

// 本番は SDK の stream() + finalMessage()、テストは台本どおりに返す偽物
export type StreamFn = (params: Params, onText: (delta: string) => void) => Promise<Message>;

export type Models = { daily: string; consult: string };

export type ChatEvent =
  | { type: 'meta'; conversationId: number }
  | { type: 'text'; text: string }
  | { type: 'tool'; label: string }
  | { type: 'pending'; pendingId: number }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type TurnDeps = { sql: postgres.Sql; stream: StreamFn; models: Models; now: () => Date };
export type TurnInput = { userId: number; conversationId: number | null; text: string; preset?: 'consult' | null };

export const MAX_TEXT = 2000;
const MAX_ROUNDS = 8;
const MAX_TOKENS = 16000;

// ツールの定義は毎回同じ（並びも固定。キャッシュのため）。読み取りのあとに提案（M4）。入力は短い値なので、
// eager_input_streaming は付けない（サーバーが入力を検証してから返す。実行の前にも zod で検証する）
const ALL_TOOLS = [...READ_TOOLS, ...PROPOSE_TOOLS];
export const TOOL_DEFS: Anthropic.Beta.Messages.BetaTool[] = ALL_TOOLS.map((t, i, all) => ({
  name: t.name,
  description: t.description,
  input_schema: z.toJSONSchema(t.input) as Anthropic.Beta.Messages.BetaTool['input_schema'],
  ...(i === all.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
}));

export function requestParams(tier: Tier, models: Models, messages: Anthropic.Beta.Messages.BetaMessageParam[]): Params {
  const base: Params = {
    model: tier === 'consult' ? models.consult : models.daily,
    max_tokens: MAX_TOKENS,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools: TOOL_DEFS,
    messages,
    cache_control: { type: 'ephemeral' },
    output_config: { effort: tier === 'consult' ? 'medium' : 'low' },
  };
  // 相談用（Sonnet 5.5）だけ、拒否されたときのサーバー側の振り替えを付ける。Haiku 5.5 は対応していない
  return tier === 'consult' ? { ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : base;
}

export async function runTurn(deps: TurnDeps, input: TurnInput, emit: (e: ChatEvent) => void): Promise<void> {
  const { sql } = deps;
  const text = input.text.trim();
  if (!text || text.length > MAX_TEXT) {
    emit({ type: 'error', message: `発言は1〜${MAX_TEXT}文字で入力してください` });
    return;
  }

  const now = deps.now();
  let conversation = input.conversationId === null ? null : await getConversation(sql, input.userId, input.conversationId);
  const tier = chooseTier(text, { preset: input.preset, current: conversation?.modelTier });
  if (!conversation) {
    conversation = await createConversation(sql, input.userId, [...text].slice(0, 30).join(''), tier, now);
  } else if (conversation.modelTier !== tier) {
    await setTier(sql, conversation.id, tier, now); // 一度 consult になったら戻さない（chooseTier が保証する）
  }
  emit({ type: 'meta', conversationId: conversation.id });

  const userContent = [
    { type: 'text', text: `（送信日時：${jstIso(now)}）` },
    { type: 'text', text },
  ];
  await appendMessages(sql, conversation.id, [{ role: 'user', content: userContent }], now);

  const memo = await shareMemo(sql);
  const history = toApiMessages(await loadMessages(sql, conversation.id));

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const message = await deps.stream(requestParams(tier, deps.models, history), (delta) => emit({ type: 'text', text: delta }));
    const at = deps.now();
    const usage = {
      input: message.usage.input_tokens,
      output: message.usage.output_tokens,
      cacheRead: message.usage.cache_read_input_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
    };
    await recordUsage(sql, {
      userId: input.userId,
      conversationId: conversation.id,
      model: message.model,
      ...usage,
      costUsd: costUsd(message.model, usage),
      at,
    });

    const assistant = { role: 'assistant' as const, content: message.content, model: message.model };
    const toolUses = message.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use');

    if (message.stop_reason === 'refusal') {
      if (message.content.length > 0) await appendMessages(sql, conversation.id, [assistant], at);
      emit({ type: 'text', text: '\nこの内容にはお答えできません。' });
      emit({ type: 'done' });
      return;
    }
    if (message.stop_reason === 'max_tokens' && toolUses.length > 0) {
      emit({ type: 'error', message: 'うまくまとまりませんでした。質問を短くしてもう一度お試しください。' });
      return;
    }
    if (message.stop_reason !== 'tool_use' || toolUses.length === 0) {
      if (message.content.length > 0) await appendMessages(sql, conversation.id, [assistant], at);
      emit({ type: 'done' });
      return;
    }

    // ツールの実行（提案の INSERT を含む）と、assistant・tool_result の保存を1つのトランザクションにする。
    // tool_use だけが残ると次の呼び出しが 400 になり、提案だけが残ると会話と食い違うため
    const conversationId = conversation.id;
    const proposed: number[] = [];
    const toolTurn = await sql.begin(async (tx) => {
      const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
      for (const use of toolUses) {
        emit({ type: 'tool', label: ALL_TOOLS.find((t) => t.name === use.name)?.progress ?? '調べています' });
        const outcome = isProposeTool(use.name)
          ? await runProposeTool({ sql: tx, conversationId, toolUseId: use.id }, use.name, use.input)
          : await runReadTool({ sql: tx, now: at, shareMemo: memo }, use.name, use.input);
        if (outcome.ok && isProposeTool(use.name)) proposed.push((outcome.result as { pending_id: number }).pending_id);
        results.push(
          outcome.ok
            ? { type: 'tool_result', tool_use_id: use.id, content: JSON.stringify(outcome.result) }
            : { type: 'tool_result', tool_use_id: use.id, content: outcome.error, is_error: true },
        );
      }
      const turn = { role: 'user' as const, content: results };
      await appendMessages(tx, conversationId, [assistant, turn], deps.now());
      return turn;
    });
    for (const pendingId of proposed) emit({ type: 'pending', pendingId });
    history.push({ role: 'assistant', content: message.content }, toolTurn);
  }
  emit({ type: 'error', message: 'うまくまとまりませんでした。質問を変えてもう一度お試しください。' });
}
