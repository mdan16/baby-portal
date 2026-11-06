import { afterAll, beforeAll, expect, test } from 'vitest';
import postgres from 'postgres';
import { shareMemo } from '../src/lib/server/chat/store.ts';
import { monthlyCost, ownPasskeys, setShareMemo } from '../src/lib/server/domain/read/settings.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
let portal: postgres.Sql;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`alter role portal password 'portal-test'`;
  const url = new URL(db.url);
  url.username = 'portal';
  url.password = 'portal-test';
  portal = postgres(url.toString(), { max: 1, onnotice: () => {} });
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ'), ('mama', 'ママ')`;
});
afterAll(async () => {
  await portal.end();
  await db.drop();
});

test('今月の利用額は JST の月で数える', async () => {
  const usage = (at: string, usd: number) =>
    db.sql`insert into app.api_usage (at, user_id, model, input_tokens, output_tokens, cost_usd) values (${at}, 1, 'm', 1, 1, ${usd})`;
  await usage('2026-10-31T23:59:00+09:00', 1); // 先月（UTC では同じ 10/31）
  await usage('2026-11-01T00:00:00+09:00', 0.25); // 今月（UTC では 10/31）
  await usage('2026-11-30T23:59:00+09:00', 0.5);
  await usage('2026-12-01T00:00:00+09:00', 9);
  expect(await monthlyCost(portal, new Date('2026-11-06T12:00:00+09:00'))).toEqual({ month: '2026-11', usd: 0.75 });
  expect(await monthlyCost(portal, new Date('2026-12-15T00:00:00+09:00'))).toEqual({ month: '2026-12', usd: 9 });
});

test('メモの設定を portal のロールで切り替え、押した人を残す', async () => {
  expect(await shareMemo(portal)).toBe(false);
  await setShareMemo(portal, true, 2, new Date('2026-11-06T00:00:00Z'));
  expect(await shareMemo(portal)).toBe(true);
  const [row] = await db.sql`select updated_by from app.settings where key = 'share_memo_with_ai'`;
  expect(row!.updated_by).toBe(2);
});

test('自分の有効なパスキーだけを出す', async () => {
  await db.sql`insert into app.passkeys (id, user_id, public_key, device_type, backed_up, device_label) values
    ('a', 1, '\\x00', 'multiDevice', true, 'iPhone / Safari'), ('b', 1, '\\x00', 'multiDevice', true, null),
    ('c', 2, '\\x00', 'multiDevice', true, 'iPad / Safari')`;
  await db.sql`update app.passkeys set revoked_at = now() where id = 'b'`;
  expect((await ownPasskeys(portal, 1)).map((p) => p.label)).toEqual(['iPhone / Safari']);
});
