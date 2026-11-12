import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { requestParams, runTurn, TOOL_DEFS, type ChatEvent, type StreamFn } from '../src/lib/server/chat/loop.ts';
import { costUsd } from '../src/lib/server/chat/pricing.ts';
import { chooseTier } from '../src/lib/server/chat/router.ts';
import { ConversationNotFound } from '../src/lib/server/chat/store.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

type Msg = Anthropic.Beta.Messages.BetaMessage;
type Params = Parameters<StreamFn>[0];

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ'), ('mama', 'ママ')`;
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな')`;
  await db.sql`
    insert into piyolog.events (child_id, event_id, type, occurred_at, value_num, memo, raw, first_seen_at, last_seen_at)
    values (1, 'f1', 'Formula', '2026-11-06T03:00+09:00', 120, '少し吐いた', '{}', now(), now())
  `;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate app.api_usage, app.messages, app.conversations restart identity cascade`;
  await db.sql`update app.settings set value = 'false' where key = 'share_memo_with_ai'`;
});

const models = { daily: 'claude-haiku-5-5', consult: 'claude-sonnet-5-5' };
const now = () => new Date('2026-11-06T12:00:00+09:00');

function msg(p: Partial<Msg> & { content: Msg['content']; stop_reason: Msg['stop_reason'] }, model = 'claude-haiku-5-5'): Msg {
  return {
    id: 'msg_x',
    type: 'message',
    role: 'assistant',
    model,
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 },
    ...p,
  } as Msg;
}
const text = (t: string) => ({ type: 'text', text: t, citations: null }) as Msg['content'][number];
const toolUse = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input }) as Msg['content'][number];

// 台本どおりに返す偽の Claude。受け取った params を記録する
function script(...replies: Msg[]) {
  const calls: Params[] = [];
  const stream: StreamFn = async (params, onText) => {
    calls.push(structuredClone(params));
    const reply = replies.shift();
    if (!reply) throw new Error('台本が足りない');
    for (const b of reply.content) if (b.type === 'text') onText(b.text);
    return reply;
  };
  return { stream, calls };
}

async function turn(stream: StreamFn, input: Partial<Parameters<typeof runTurn>[1]> & { text: string }) {
  const events: ChatEvent[] = [];
  await runTurn({ sql: db.sql, stream, models, now }, { userId: 1, conversationId: null, ...input }, (e) => events.push(e));
  return events;
}

describe('runTurn', () => {
  test('ツールを呼んでから答える。履歴・利用量を保存し、テキストと進捗を送る', async () => {
    const { stream, calls } = script(
      msg({ content: [text('調べます。'), toolUse('t1', 'get_feeding', { from: '2026-11-06', to: '2026-11-06' })], stop_reason: 'tool_use' }),
      msg({ content: [text('今日はミルクを120ml飲みました。')], stop_reason: 'end_turn' }),
    );
    const events = await turn(stream, { text: '今日のミルクは？' });
    expect(events).toEqual([
      { type: 'meta', conversationId: 1 },
      { type: 'text', text: '調べます。' },
      { type: 'tool', label: '授乳とミルクを調べています' },
      { type: 'text', text: '今日はミルクを120ml飲みました。' },
      { type: 'done' },
    ]);

    // 2回目の呼び出しには、tool_use と tool_result が付いている
    const second = calls[1]!.messages;
    expect(second.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    const result = (second[2]!.content as Anthropic.Beta.Messages.BetaToolResultBlockParam[])[0]!;
    expect(result).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
    expect(JSON.parse(result.content as string).children[0].records[0]).toMatchObject({ ml: 120 });
    expect(result.content).not.toContain('吐いた'); // メモは設定が OFF なので渡さない

    // 送信日時は user の発言の先頭のブロック。system には入れない
    expect((second[0]!.content as { text: string }[])[0]!.text).toBe('（送信日時：2026-11-06T12:00+09:00）');
    expect(JSON.stringify(calls[0]!.system)).not.toContain('2026');

    const rows = await db.sql`select seq, role, model from app.messages order by seq`;
    expect(rows).toEqual([
      { seq: 0, role: 'user', model: null },
      { seq: 1, role: 'assistant', model: 'claude-haiku-5-5' },
      { seq: 2, role: 'user', model: null },
      { seq: 3, role: 'assistant', model: 'claude-haiku-5-5' },
    ]);
    const [conv] = await db.sql`select title, model_tier from app.conversations`;
    expect(conv).toEqual({ title: '今日のミルクは？', model_tier: 'daily' });
    const usage = await db.sql`select model, input_tokens, cache_read_tokens, cost_usd::float8 from app.api_usage`;
    expect(usage).toHaveLength(2);
    expect(usage[0]).toEqual({
      model: 'claude-haiku-5-5',
      input_tokens: 1000,
      cache_read_tokens: 500,
      cost_usd: costUsd('claude-haiku-5-5', { input: 1000, output: 100, cacheRead: 500, cacheWrite: 0 }),
    });
  });

  test('続きの発言は保存した履歴（thinking なども content のまま）を渡す', async () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'sig' } as unknown as Msg['content'][number];
    const first = script(msg({ content: [thinking, text('こんにちは')], stop_reason: 'end_turn' }));
    await turn(first.stream, { text: 'こんにちは' });
    const second = script(msg({ content: [text('はい')], stop_reason: 'end_turn' }));
    await turn(second.stream, { text: 'ありがとう', conversationId: 1 });
    const sent = second.calls[0]!.messages;
    expect(sent.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(sent[1]!.content).toEqual([thinking, text('こんにちは')]);
  });

  test('症状の語があれば相談用のモデルにし、その会話はずっと相談用にする', async () => {
    const a = script(msg({ content: [text('…')], stop_reason: 'end_turn' }, 'claude-sonnet-5-5'));
    await turn(a.stream, { text: '熱が38度あります' });
    expect(a.calls[0]!.model).toBe('claude-sonnet-5-5');
    expect(a.calls[0]!.fallbacks).toBe('default');
    expect(a.calls[0]!.output_config).toEqual({ effort: 'medium' });
    const b = script(msg({ content: [text('…')], stop_reason: 'end_turn' }, 'claude-sonnet-5-5'));
    await turn(b.stream, { text: 'ありがとう', conversationId: 1 });
    expect(b.calls[0]!.model).toBe('claude-sonnet-5-5');
    const [conv] = await db.sql`select model_tier from app.conversations`;
    expect(conv!.model_tier).toBe('consult');
  });

  test('日常のモデルには振り替えを付けず、effort は low', () => {
    const p = requestParams('daily', models, []);
    expect(p.model).toBe('claude-haiku-5-5');
    expect(p.fallbacks).toBeUndefined();
    expect(p.betas).toBeUndefined();
    expect(p.output_config).toEqual({ effort: 'low' });
    expect(p.cache_control).toEqual({ type: 'ephemeral' });
    expect(p.tool_choice).toBeUndefined();
  });

  test('ツールの入力の誤りは is_error で返し、Claude に直させる', async () => {
    const { stream, calls } = script(
      msg({ content: [toolUse('t1', 'get_sleep', { from: '2026-11-06', to: '2026-11-01' })], stop_reason: 'tool_use' }),
      msg({ content: [text('期間を直しました')], stop_reason: 'end_turn' }),
    );
    await turn(stream, { text: '睡眠は？' });
    const result = (calls[1]!.messages[2]!.content as Anthropic.Beta.Messages.BetaToolResultBlockParam[])[0]!;
    expect(result).toMatchObject({ is_error: true, content: 'from は to 以前の日付にしてください' });
  });

  test('メモを渡す設定が ON なら、ツールの結果にメモが入る', async () => {
    await db.sql`update app.settings set value = 'true' where key = 'share_memo_with_ai'`;
    const { stream, calls } = script(
      msg({ content: [toolUse('t1', 'get_timeline', { from: '2026-11-06', to: '2026-11-06' })], stop_reason: 'tool_use' }),
      msg({ content: [text('…')], stop_reason: 'end_turn' }),
    );
    await turn(stream, { text: '今日の記録' });
    expect(JSON.stringify(calls[1]!.messages[2])).toContain('吐いた');
  });

  test('拒否されたら短い文言を出す。tool_use が max_tokens で切れたら実行しない', async () => {
    const refused = await turn(script(msg({ content: [], stop_reason: 'refusal' })).stream, { text: 'x' });
    expect(refused.slice(-2)).toEqual([{ type: 'text', text: '\nこの内容にはお答えできません。' }, { type: 'done' }]);
    const cut = await turn(
      script(msg({ content: [toolUse('t1', 'get_sleep', { from: '2026-11-06' })], stop_reason: 'max_tokens' })).stream,
      { text: 'y' },
    );
    expect(cut.at(-1)).toMatchObject({ type: 'error' });
    // 切れた tool_use は保存しない（次の呼び出しが 400 にならないように）
    const roles = await db.sql`select role from app.messages m join app.conversations c on c.id = m.conversation_id where c.title = 'y'`;
    expect(roles.map((r) => r.role)).toEqual(['user']);
  });

  test('8回で終わらなければエラーにする', async () => {
    const loops = Array.from({ length: 8 }, (_, i) =>
      msg({ content: [toolUse(`t${i}`, 'get_feed_status', {})], stop_reason: 'tool_use' }),
    );
    const { stream, calls } = script(...loops);
    const events = await turn(stream, { text: 'ずっと調べて' });
    expect(calls).toHaveLength(8);
    expect(events.at(-1)).toMatchObject({ type: 'error' });
  });

  test('他人の会話には書けない。長すぎる発言は断る', async () => {
    await turn(script(msg({ content: [text('a')], stop_reason: 'end_turn' })).stream, { text: 'パパの会話' });
    await expect(turn(script().stream, { text: 'のぞき見', conversationId: 1, userId: 2 } as never)).rejects.toThrow(ConversationNotFound);
    const events = await turn(script().stream, { text: 'あ'.repeat(2001) });
    expect(events).toEqual([{ type: 'error', message: '発言は1〜2000文字で入力してください' }]);
  });
});

describe('振り分けと単価', () => {
  test('chooseTier', () => {
    expect(chooseTier('今日のまとめ')).toBe('daily');
    expect(chooseTier('ミルクを吐いた')).toBe('consult');
    expect(chooseTier('病院に行くべき？')).toBe('consult');
    expect(chooseTier('今週の睡眠', { preset: 'consult' })).toBe('consult');
    expect(chooseTier('ありがとう', { current: 'consult' })).toBe('consult');
  });

  test('costUsd：キャッシュの読み取りは 0.1 倍、書き込みは 1.25 倍。知らないモデルは Sonnet の単価', () => {
    expect(costUsd('claude-sonnet-5-5', { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(2);
    expect(costUsd('claude-sonnet-5-5', { input: 0, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 })).toBe(10 + 0.2 + 2.5);
    expect(costUsd('claude-haiku-5-5', { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })).toBe(0.6);
    expect(costUsd('claude-unknown', { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(2);
  });

  test('ツールの定義：最後だけに cache_control、入力は JSON Schema', () => {
    expect(TOOL_DEFS.filter((t) => t.cache_control).map((t) => t.name)).toEqual(['propose_correction']);
    expect(TOOL_DEFS[1]!.input_schema).toMatchObject({ type: 'object', required: ['from', 'to'] });
    // 読み取りのあとに提案。提案の入力は種類の定義から作り、必須の項目だけが required
    expect(TOOL_DEFS.map((t) => t.name).slice(9)).toEqual([
      'propose_condition',
      'propose_visit',
      'propose_medication',
      'propose_allergy',
      'propose_vaccination',
      'propose_note',
      'propose_correction',
    ]);
    expect(TOOL_DEFS.find((t) => t.name === 'propose_vaccination')!.input_schema).toMatchObject({
      required: ['vaccinated_on', 'vaccine_name'],
    });
  });
});
