import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { toBubbles } from '../src/lib/server/chat/view.ts';
import { loadMessages } from '../src/lib/server/chat/store.ts';
import { cardsForConversation, getPendingCard, listPendingCards, pendingCount } from '../src/lib/server/domain/health/card.ts';
import { cancelPending, confirmPending } from '../src/lib/server/domain/health/pending.ts';
import { pendingId, readJson, respond } from '../src/lib/server/domain/health/pending-api.ts';
import { runProposeTool } from '../src/lib/server/domain/health/propose.ts';
import { createRecord } from '../src/lib/server/domain/health/write.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
const now = new Date('2026-11-06T12:00:00+09:00');
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ')`;
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'はな')`;
});
afterAll(async () => {
  await db.drop();
});
beforeEach(async () => {
  await db.sql`truncate app.pending_records, app.messages, app.conversations restart identity cascade`;
  await db.sql`insert into app.conversations (user_id, title) values (1, 'テスト')`;
});

let n = 0;
const propose = (name: string, input: unknown, toolUseId = `tu${++n}`) =>
  db.sql.begin((tx) => runProposeTool({ sql: tx, conversationId: 1, toolUseId }, name, input));

describe('カード', () => {
  test('新しい記録：値のある項目を日本語で、フォームには提案の値', async () => {
    const visit = await createRecord(db.sql, { kind: 'visit', childId: 1, data: { visit_date: '2026-11-03', facility: '小児科' }, by: 1, source: 'manual' });
    await propose('propose_medication', { name: 'カロナール', start_date: '2026-11-03', visit_id: visit.id });
    const card = (await getPendingCard(db.sql, 1))!;
    expect(card).toMatchObject({ kind: 'medication', kindLabel: '薬', action: 'create', status: 'pending', childName: 'はな', recordId: null });
    expect(card.rows).toEqual([
      { label: '薬の名前', value: 'カロナール' },
      { label: '飲みはじめ', value: '2026-11-03' },
      { label: '処方された受診', value: '小児科（2026-11-03）' },
    ]);
    expect(card.values).toEqual({ name: 'カロナール', start_date: '2026-11-03', end_date: '', dosage_note: '', visit_id: String(visit.id) });
    expect(card.refs.visit_id).toEqual([{ id: visit.id, label: '小児科（2026-11-03）' }]);
  });

  test('訂正：変わる項目に今の値、フォームには今の行に変更を重ねた値。保存後は記録へのリンク', async () => {
    const row = await createRecord(db.sql, { kind: 'condition', childId: 1, data: { name: '中耳炎', status: 'treating' }, by: 1, source: 'manual' });
    await propose('propose_correction', { kind: 'condition', id: row.id, version: 1, changes: { status: 'resolved' }, reason: '治った' });
    const card = (await getPendingCard(db.sql, 1))!;
    expect(card.rows).toEqual([{ label: '状態', before: '治療中', value: '治った' }]);
    expect(card.reason).toBe('治った');
    expect(card.values).toMatchObject({ name: '中耳炎', status: 'resolved' });
    expect(card.recordId).toBe(row.id);
    await confirmPending(db.sql, { id: 1, by: 1, now });
    expect((await getPendingCard(db.sql, 1))!.status).toBe('confirmed');
  });

  test('修正して保存したあとは、保存した値を出す', async () => {
    await propose('propose_visit', { visit_date: '2026-11-11', facility: 'さくら小児科' });
    await confirmPending(db.sql, {
      id: 1,
      by: 1,
      now,
      values: { visit_date: '2026-11-10', facility: 'さくら小児科（夜間）', reason: '', diagnosis: '', instructions: '', condition_id: '' },
    });
    expect((await getPendingCard(db.sql, 1))!.rows).toEqual([
      { label: '受診日', value: '2026-11-10' },
      { label: '病院', value: 'さくら小児科（夜間）' },
    ]);
    const row = await createRecord(db.sql, { kind: 'allergy', childId: 1, data: { target: '卵' }, by: 1, source: 'manual' });
    await propose('propose_correction', { kind: 'allergy', id: row.id, version: 1, changes: { certainty: 'suspected' } });
    await confirmPending(db.sql, { id: 2, by: 1, now, values: { target: '卵', reaction: '', certainty: 'diagnosed', confirmed_date: '' } });
    expect((await getPendingCard(db.sql, 2))!.rows).toEqual([{ label: '確かさ', before: '—', value: '診断あり' }]);
  });

  test('確認待ちの一覧と件数、会話の履歴へのカードの付け方', async () => {
    await propose('propose_note', { body: 'a' }, 'use-a');
    await propose('propose_note', { body: 'b' }, 'use-b');
    await db.sql`
      insert into app.messages (conversation_id, seq, role, content) values
        (1, 0, 'user', ${db.sql.json([{ type: 'text', text: 'メモして' }])}),
        (1, 1, 'assistant', ${db.sql.json([{ type: 'tool_use', id: 'use-a', name: 'propose_note', input: {} }, { type: 'tool_use', id: 'use-b', name: 'propose_note', input: {} }])}),
        (1, 2, 'user', ${db.sql.json([{ type: 'tool_result', tool_use_id: 'use-a', content: '{}' }])}),
        (1, 3, 'assistant', ${db.sql.json([{ type: 'text', text: 'カードで保存してください' }])})
    `;
    await cancelPending(db.sql, { id: 2, by: 1, now });
    expect(await pendingCount(db.sql)).toBe(1);
    expect((await listPendingCards(db.sql)).map((c) => c.id)).toEqual([1]);

    // 取り消しの知らせ（event）は画面の吹き出しに出さない
    const bubbles = toBubbles(await loadMessages(db.sql, 1), await cardsForConversation(db.sql, 1));
    expect(bubbles.map((b) => b.role)).toEqual(['user', 'assistant']);
    const a = bubbles[1]!;
    expect(a.role === 'assistant' && a.cards.map((c) => [c.id, c.status])).toEqual([
      [1, 'pending'],
      [2, 'cancelled'],
    ]);
    expect(a.role === 'assistant' && a.tools).toEqual(['記録の内容をまとめました', '記録の内容をまとめました']);
  });
});

describe('API の共通部分', () => {
  const req = (body: unknown, type = 'application/json') =>
    new Request('http://x/', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });

  test('JSON 以外と不正な id は受け付けない', async () => {
    expect(await readJson(req({}, 'application/x-www-form-urlencoded'))).toBeUndefined();
    expect(await readJson(req({ a: 1 }))).toEqual({ a: 1 });
    expect(pendingId('0')).toBeNull();
    expect(pendingId('x')).toBeNull();
    expect(pendingId('3')).toBe(3);
  });

  test('結果と失敗を状態コードで返す', async () => {
    await propose('propose_visit', { visit_date: '2026-11-03' });
    const invalid = await respond(db.sql, 1, () =>
      confirmPending(db.sql, { id: 1, by: 1, now, values: { visit_date: 'x', facility: '', reason: '', diagnosis: '', instructions: '', condition_id: '' } }),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ errors: { visit_date: expect.stringContaining('受診日') }, card: { status: 'pending' } });

    const ok = await respond(db.sql, 1, () => confirmPending(db.sql, { id: 1, by: 1, now }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).card.status).toBe('confirmed');

    const again = await respond(db.sql, 1, () => cancelPending(db.sql, { id: 1, by: 1, now }));
    expect(again.status).toBe(409);
    expect((await respond(db.sql, 99, () => cancelPending(db.sql, { id: 99, by: 1, now }))).status).toBe(404);
  });
});
