import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { runTurn, type ChatEvent, type StreamFn } from '../src/lib/server/chat/loop.ts';
import { loadMessages, toApiMessages, type StoredMessage } from '../src/lib/server/chat/store.ts';
import { cancelPending, confirmPending, PendingResolved } from '../src/lib/server/domain/health/pending.ts';
import { runProposeTool } from '../src/lib/server/domain/health/propose.ts';
import { createRecord, InvalidRecord, updateRecord, VersionConflict } from '../src/lib/server/domain/health/write.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
const now = new Date('2026-11-06T12:00:00+09:00');
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ'), ('mama', 'ママ')`;
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな')`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate app.pending_records, app.messages, app.api_usage, app.conversations restart identity cascade`;
  await db.sql`insert into app.conversations (user_id, title) values (1, 'テスト')`;
});

let seq = 0;
// 提案のツールを、ループと同じくトランザクションの中で動かす
const propose = (name: string, input: unknown) =>
  db.sql.begin((tx) => runProposeTool({ sql: tx, conversationId: 1, toolUseId: `tu${++seq}` }, name, input));
const pendings = () => db.sql`select id, kind, action, status, payload from app.pending_records order by id`;

describe('提案', () => {
  test('検証した値を確認待ちに入れ、記録はまだ書かない', async () => {
    const r = await propose('propose_visit', { visit_date: '2026-11-03', facility: ' みどり小児科 ', reason: '発熱' });
    expect(r).toEqual({ ok: true, result: expect.objectContaining({ pending_id: 1, status: 'awaiting_user_confirmation' }) });
    const [p] = await pendings();
    expect(p).toMatchObject({ kind: 'visit', action: 'create', status: 'pending' });
    expect(p!.payload).toMatchObject({ visit_date: '2026-11-03', facility: 'みどり小児科', diagnosis: null });
    expect(await db.sql`select * from health.visits`).toHaveLength(0);
  });

  test('値の誤り・知らない子どもは Claude に返し、確認待ちを作らない', async () => {
    const bad = await propose('propose_visit', { visit_date: '11/3' });
    expect(bad).toEqual({ ok: false, error: expect.stringContaining('受診日は YYYY-MM-DD') });
    const noName = await propose('propose_condition', { onset_date: '2026-11-01' });
    expect(noName.ok).toBe(false);
    const child = await propose('propose_note', { child: 'そら', body: 'x' });
    expect(child).toEqual({ ok: false, error: '子ども「そら」が見つかりません（はな）' });
    expect(await pendings()).toHaveLength(0);
  });

  test('子どもが2人なら child が要る', async () => {
    await db.sql`insert into piyolog.children (slug, display_name) values ('second', 'そら')`;
    try {
      expect((await propose('propose_note', { body: 'x' })).ok).toBe(false);
      expect((await propose('propose_note', { child: 'そら', body: 'x' })).ok).toBe(true);
    } finally {
      await db.sql`delete from app.pending_records`;
      await db.sql`delete from piyolog.children where slug = 'second'`;
    }
  });

  test('訂正の提案は、記録と版を確かめる', async () => {
    const row = await createRecord(db.sql, { kind: 'condition', childId: 1, data: { name: '中耳炎', status: 'treating' }, by: 1, source: 'manual' });
    const stale = await propose('propose_correction', { kind: 'condition', id: row.id, version: 2, changes: { status: 'resolved' } });
    expect(stale).toEqual({ ok: false, error: '記録が変わっています（今の version は 1）。もう一度調べてから提案してください' });
    const none = await propose('propose_correction', { kind: 'condition', id: 999, version: 1, changes: { status: 'resolved' } });
    expect(none.ok).toBe(false);
    const empty = await propose('propose_correction', { kind: 'condition', id: row.id, version: 1, changes: {} });
    expect(empty.ok).toBe(false);
    const ok = await propose('propose_correction', {
      kind: 'condition',
      id: row.id,
      version: 1,
      changes: { status: 'resolved', resolved_date: '2026-11-05' },
      reason: '治った',
    });
    expect(ok.ok).toBe(true);
    const [p] = await db.sql`select action, record_id, expected_version, payload, reason from app.pending_records`;
    expect(p).toMatchObject({ action: 'update', record_id: String(row.id), expected_version: 1, reason: '治った' });
    expect(p!.payload).toEqual({ status: 'resolved', resolved_date: '2026-11-05' });
  });
});

const events = async () =>
  (await loadMessages(db.sql, 1)).filter((m) => m.role === 'event').map((m) => (m.content[0] as { text: string }).text);

describe('確定と取り消し', () => {
  test('保存すると、押した人の記録になり、履歴に pending_id が入り、会話に知らせが残る', async () => {
    await propose('propose_visit', { visit_date: '2026-11-03', facility: 'みどり小児科' });
    const { record, pending } = await confirmPending(db.sql, { id: 1, by: 2, now });
    expect(record).toMatchObject({ facility: 'みどり小児科', source: 'chat', recorded_by: 2 });
    expect(pending).toMatchObject({ status: 'confirmed', edited: false, resolved_by: 2 });
    const [rev] = await db.sql`select pending_id, changed_by from health.record_revisions where record_type = 'visits'`;
    expect(rev).toEqual({ pending_id: '1', changed_by: 2 });
    expect(await events()).toEqual([`[システム] 確認カードで、受診「みどり小児科（2026-11-03）」の記録#${record.id}を保存しました`]);
    await expect(confirmPending(db.sql, { id: 1, by: 1, now })).rejects.toBeInstanceOf(PendingResolved);
    await expect(cancelPending(db.sql, { id: 1, by: 1, now })).rejects.toBeInstanceOf(PendingResolved);
  });

  test('修正して保存すると、その値で保存し edited になる。検証に失敗すれば確認待ちのまま', async () => {
    await propose('propose_medication', { name: 'カロナール' });
    const values = { name: 'カロナール細粒', start_date: '2026-11-03', end_date: '', dosage_note: '', visit_id: '' };
    await expect(confirmPending(db.sql, { id: 1, by: 1, now, values: { ...values, start_date: 'x' } })).rejects.toBeInstanceOf(InvalidRecord);
    expect((await pendings())[0]!.status).toBe('pending');
    const { record, pending } = await confirmPending(db.sql, { id: 1, by: 1, now, values });
    expect(record).toMatchObject({ name: 'カロナール細粒', start_date: '2026-11-03' });
    expect(pending.edited).toBe(true);
    expect((await events())[0]).toContain('を修正して保存しました');
  });

  test('取り消すと記録は書かず、知らせが残る', async () => {
    await propose('propose_note', { body: 'x' });
    expect((await cancelPending(db.sql, { id: 1, by: 1, now })).status).toBe('cancelled');
    expect(await db.sql`select * from health.notes`).toHaveLength(0);
    expect(await events()).toEqual(['[システム] 確認カードで、メモの記録の保存を取り消しました']);
  });

  test('訂正は提案した時点の版で行い、その後に変わっていたら確認待ちのまま', async () => {
    const row = await createRecord(db.sql, { kind: 'allergy', childId: 1, data: { target: '卵' }, by: 1, source: 'manual' });
    await propose('propose_correction', { kind: 'allergy', id: row.id, version: 1, changes: { certainty: 'diagnosed' } });
    await updateRecord(db.sql, { kind: 'allergy', id: row.id, expectedVersion: 1, changes: { reaction: '発疹' }, by: 2 });
    await expect(confirmPending(db.sql, { id: 1, by: 1, now })).rejects.toBeInstanceOf(VersionConflict);
    expect((await pendings())[0]!.status).toBe('pending');
    expect(await events()).toEqual([]);
  });

  test('訂正を修正して保存すると、今の行と比べて変わった項目だけを書く', async () => {
    const row = await createRecord(db.sql, { kind: 'allergy', childId: 1, data: { target: '卵', reaction: '発疹' }, by: 1, source: 'manual' });
    await propose('propose_correction', { kind: 'allergy', id: row.id, version: 1, changes: { certainty: 'suspected' } });
    const { record } = await confirmPending(db.sql, {
      id: 1,
      by: 1,
      now,
      values: { target: '卵', reaction: '発疹', certainty: 'diagnosed', confirmed_date: '' },
    });
    expect(record).toMatchObject({ certainty: 'diagnosed', version: 2 });
    expect((await events())[0]).toContain('を修正して訂正しました');
  });
});

describe('知らせを Claude に送る履歴', () => {
  const m = (seq: number, role: StoredMessage['role'], content: unknown[]): StoredMessage => ({
    seq,
    role,
    content: content as StoredMessage['content'],
    model: null,
  });
  const t = (text: string) => ({ type: 'text', text });

  test('知らせは後の最初の発言の先頭に付き、tool_result や assistant には付かない', () => {
    const out = toApiMessages([
      m(0, 'user', [t('受診を記録して')]),
      m(1, 'assistant', [{ type: 'tool_use', id: 'a', name: 'propose_visit', input: {} }]),
      m(2, 'user', [{ type: 'tool_result', tool_use_id: 'a', content: '{}' }]),
      m(3, 'event', [t('[システム] 保存しました')]),
      m(4, 'assistant', [{ type: 'tool_use', id: 'b', name: 'get_sleep', input: {} }]),
      m(5, 'user', [{ type: 'tool_result', tool_use_id: 'b', content: '{}' }]),
      m(6, 'assistant', [t('どうぞ')]),
      m(7, 'user', [t('（送信日時）'), t('ありがとう')]),
    ]);
    expect(out.map((x) => x.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(out[4]!.content).toEqual([{ type: 'tool_result', tool_use_id: 'b', content: '{}' }]);
    expect(out[6]!.content).toEqual([t('[システム] 保存しました'), t('（送信日時）'), t('ありがとう')]);
  });

  test('まだ後に発言が無い知らせは送らない', () => {
    expect(toApiMessages([m(0, 'user', [t('a')]), m(1, 'assistant', [t('b')]), m(2, 'event', [t('c')])])).toHaveLength(2);
  });
});

describe('ループ', () => {
  type Msg = Anthropic.Beta.Messages.BetaMessage;
  const msg = (content: unknown[], stop_reason: Msg['stop_reason']) =>
    ({
      id: 'x',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      content,
      stop_reason,
    }) as Msg;

  test('提案のツールで pending イベントが出て、tool_result に pending_id が入り、次の発言に知らせが付く', async () => {
    await db.sql`truncate app.conversations restart identity cascade`;
    const calls: Parameters<StreamFn>[0][] = [];
    const replies = [
      msg([{ type: 'tool_use', id: 'u1', name: 'propose_note', input: { body: '保育園は休み' } }], 'tool_use'),
      msg([{ type: 'text', text: 'カードで保存してください。' }], 'end_turn'),
      msg([{ type: 'text', text: 'わかりました。' }], 'end_turn'),
    ];
    const stream: StreamFn = async (params) => {
      calls.push(structuredClone(params));
      return replies.shift()!;
    };
    const deps = { sql: db.sql, stream, models: { daily: 'h', consult: 's' }, now: () => now };
    const ev: ChatEvent[] = [];
    await runTurn(deps, { userId: 1, conversationId: null, text: 'メモして' }, (e) => ev.push(e));
    expect(ev).toContainEqual({ type: 'tool', label: '記録の内容をまとめています' });
    expect(ev).toContainEqual({ type: 'pending', pendingId: 1 });
    const result = (calls[1]!.messages.at(-1)!.content as { type: string; content: string }[])[0]!;
    expect(JSON.parse(result.content)).toMatchObject({ pending_id: 1, status: 'awaiting_user_confirmation' });

    await confirmPending(db.sql, { id: 1, by: 1, now });
    await runTurn(deps, { userId: 1, conversationId: 1, text: '保存した' }, () => {});
    const last = calls[2]!.messages.at(-1)!.content as { text: string }[];
    expect(last[0]!.text).toMatch(/^\[システム\] 確認カードで、メモ「保育園は休み」の記録#\d+を保存しました$/);
    expect(last.at(-1)!.text).toBe('保存した');
  });

  test('提案の入力の誤りは is_error で返し、確認待ちを作らない', async () => {
    await db.sql`truncate app.conversations restart identity cascade`;
    const replies = [
      msg([{ type: 'tool_use', id: 'u9', name: 'propose_visit', input: { facility: 'x' } }], 'tool_use'),
      msg([{ type: 'text', text: '受診日を教えてください。' }], 'end_turn'),
    ];
    const calls: Parameters<StreamFn>[0][] = [];
    const stream: StreamFn = async (params) => {
      calls.push(structuredClone(params));
      return replies.shift()!;
    };
    await runTurn({ sql: db.sql, stream, models: { daily: 'h', consult: 's' }, now: () => now }, { userId: 1, conversationId: null, text: '受診' }, () => {});
    const result = (calls[1]!.messages.at(-1)!.content as { is_error?: boolean }[])[0]!;
    expect(result.is_error).toBe(true);
    expect(await pendings()).toHaveLength(0);
  });
});

