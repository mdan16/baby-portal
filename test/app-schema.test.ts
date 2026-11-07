import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into app.users (name, display_name) values ('papa', 'パパ')`;
  await db.sql`insert into app.invites (token_hash, user_id, expires_at) values ('h1', 1, now() + interval '1 day')`;
  await db.sql`insert into app.passkeys (id, user_id, public_key, device_type, backed_up)
    values ('c1', 1, '\\x00', 'multiDevice', true)`;
  await db.sql`insert into app.sessions (id, user_id, expires_at) values ('s1', 1, now() + interval '90 days')`;
  await db.sql`insert into app.auth_challenges (id, purpose, challenge, invite_token_hash, expires_at)
    values ('a1', 'register', 'x', 'h1', now() + interval '5 minutes')`;
});
afterAll(async () => {
  await db.drop();
});

class Rollback extends Error {}
// ロールを切り替えて文を実行し、権限エラーかどうかを返す
async function allowed(role: string, statement: string): Promise<boolean> {
  try {
    await db.sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${role}`);
      await tx.unsafe(statement);
      throw new Rollback();
    });
  } catch (e) {
    if (e instanceof Rollback) return true;
    if ((e as { code?: string }).code === '42501') return false;
    throw e;
  }
  return true;
}

describe('portal の権限', () => {
  test('ユーザーは読むだけ', async () => {
    expect(await allowed('portal', 'select * from app.users')).toBe(true);
    expect(await allowed('portal', `insert into app.users (name, display_name) values ('x', 'x')`)).toBe(false);
    expect(await allowed('portal', `update app.users set display_name = 'x'`)).toBe(false);
    expect(await allowed('portal', 'delete from app.users')).toBe(false);
  });

  test('招待は作れず、使用済みにすることと消すことだけできる', async () => {
    expect(
      await allowed('portal', `insert into app.invites (token_hash, user_id, expires_at) values ('h2', 1, now())`),
    ).toBe(false);
    expect(await allowed('portal', `update app.invites set used_at = now()`)).toBe(true);
    expect(await allowed('portal', `update app.invites set expires_at = now() + interval '1 year'`)).toBe(false);
    expect(await allowed('portal', 'delete from app.invites')).toBe(true);
  });

  test('パスキーは登録でき、カウンタなどだけ更新でき、消せない', async () => {
    expect(
      await allowed(
        'portal',
        `insert into app.passkeys (id, user_id, public_key, device_type, backed_up) values ('c2', 1, '\\x00', 'singleDevice', false)`,
      ),
    ).toBe(true);
    expect(await allowed('portal', 'update app.passkeys set counter = 1, last_used_at = now()')).toBe(true);
    expect(await allowed('portal', 'update app.passkeys set revoked_at = now()')).toBe(true);
    expect(await allowed('portal', 'update app.passkeys set user_id = 1')).toBe(false);
    expect(await allowed('portal', `update app.passkeys set public_key = '\\x01'`)).toBe(false);
    expect(await allowed('portal', 'delete from app.passkeys')).toBe(false);
  });

  test('セッションとチャレンジは読み書きと削除ができる', async () => {
    expect(await allowed('portal', `insert into app.sessions (id, user_id, expires_at) values ('s2', 1, now())`)).toBe(true);
    expect(await allowed('portal', 'update app.sessions set last_seen_at = now()')).toBe(true);
    expect(await allowed('portal', 'delete from app.sessions')).toBe(true);
    expect(await allowed('portal', 'delete from app.auth_challenges')).toBe(true);
  });

  test('poller は app を触れない', async () => {
    expect(await allowed('poller', 'select * from app.sessions')).toBe(false);
  });

  test('system_status は backup だけが書き、portal は読むだけ', async () => {
    const upsert = `insert into app.system_status (key, ok, at) values ('backup', true, now())
      on conflict (key) do update set ok = excluded.ok, at = excluded.at`;
    expect(await allowed('backup', upsert)).toBe(true);
    expect(await allowed('portal', upsert)).toBe(false);
    expect(await allowed('portal', 'select * from app.system_status')).toBe(true);
    expect(await allowed('backup', `insert into app.sessions (id, user_id, expires_at) values ('s3', 1, now())`)).toBe(false);
    expect(await allowed('backup', 'delete from app.system_status')).toBe(false);
  });

  test('会話は作れて題名と区分だけ変えられる。メッセージと利用量は追記だけ', async () => {
    await db.sql`insert into app.conversations (user_id, title) values (1, 'x') on conflict do nothing`;
    expect(await allowed('portal', `insert into app.conversations (user_id, title) values (1, 't')`)).toBe(true);
    expect(await allowed('portal', `update app.conversations set title = 'y', model_tier = 'consult', updated_at = now()`)).toBe(true);
    expect(await allowed('portal', `update app.conversations set user_id = 2`)).toBe(false);
    const msg = `insert into app.messages (conversation_id, seq, role, content) values (1, 0, 'user', '[]')`;
    expect(await allowed('portal', msg)).toBe(true);
    await db.sql.unsafe(msg);
    expect(await allowed('portal', `update app.messages set content = '[]'`)).toBe(false);
    expect(await allowed('portal', 'delete from app.messages')).toBe(false);
    const usage = `insert into app.api_usage (user_id, model, input_tokens, output_tokens, cost_usd) values (1, 'm', 1, 1, 0)`;
    expect(await allowed('portal', usage)).toBe(true);
    expect(await allowed('portal', 'update app.api_usage set cost_usd = 0')).toBe(false);
  });

  test('設定は portal が読み書きでき、メモは既定で Claude に渡さない', async () => {
    const [row] = await db.sql`select value from app.settings where key = 'share_memo_with_ai'`;
    expect(row!.value).toBe(false);
    expect(await allowed('portal', `update app.settings set value = 'true', updated_by = 1, updated_at = now()`)).toBe(true);
  });

  test('backup は app を読める', async () => {
    expect(await allowed('backup', 'select * from app.passkeys')).toBe(true);
  });
});

test('招待を消すと、それを使っている登録中のチャレンジも消える', async () => {
  await db.sql`delete from app.invites where token_hash = 'h1'`;
  const rows = await db.sql`select 1 from app.auth_challenges where id = 'a1'`;
  expect(rows.length).toBe(0);
});
