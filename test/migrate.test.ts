import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runMigrations } from '../src/lib/server/db/migrate.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
  await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'テスト')`;
});
afterAll(async () => {
  await db.drop();
});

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
class Rollback extends Error {}

const insertEvent = `insert into piyolog.events (child_id, event_id, type, occurred_at, raw, first_seen_at, last_seen_at)
  values (1, 'e1', 'Pee', now(), '{}', now(), now())`;

describe('権限', () => {
  test('poller は events に書けるが children は読むだけ', async () => {
    expect(await allowed('poller', insertEvent)).toBe(true);
    expect(await allowed('poller', 'update piyolog.feed_state set period = period')).toBe(true);
    expect(await allowed('poller', 'select * from piyolog.children')).toBe(true);
    expect(await allowed('poller', `insert into piyolog.children (slug, display_name) values ('x', 'x')`)).toBe(false);
  });

  test('portal は piyolog を読むだけ（children の表示名と誕生日だけ更新できる）', async () => {
    expect(await allowed('portal', 'select * from piyolog.events')).toBe(true);
    expect(await allowed('portal', insertEvent)).toBe(false);
    expect(await allowed('portal', `update piyolog.children set birth_date = '2026-01-01'`)).toBe(true);
    expect(await allowed('portal', `update piyolog.children set slug = 'x'`)).toBe(false);
  });

  test('物理 DELETE は誰もできない', async () => {
    expect(await allowed('poller', 'delete from piyolog.events')).toBe(false);
    expect(await allowed('portal', 'delete from piyolog.events')).toBe(false);
  });

  test('backup は全体を読める', async () => {
    expect(await allowed('backup', 'select * from piyolog.events')).toBe(true);
    expect(await allowed('backup', insertEvent)).toBe(false);
  });
});

test('マイグレーションは再実行しても壊れず、パスワードを設定できる', async () => {
  await runMigrations(db.url, { passwords: { poller: "p'w" } });
  const [row] = await db.sql<{ ok: boolean }[]>`select rolpassword is not null as ok from pg_authid where rolname = 'poller'`;
  expect(row!.ok).toBe(true);
});
