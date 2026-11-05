import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTempDb, type TempDb } from './helpers/db.ts';

let db: TempDb;
beforeAll(async () => {
  db = await createTempDb();
});
afterAll(async () => {
  await db.drop();
});

test('一時DBは PostgreSQL 18', async () => {
  const [row] = await db.sql<{ v: string }[]>`select current_setting('server_version_num') as v`;
  expect(Number(row!.v)).toBeGreaterThanOrEqual(180000);
});

// db/client.ts の注意の根拠。drizzle を通した sql では、Date を渡す生の SQL が失敗する
test('createDb の sql は日時の serializer が置き換わる（生の SQL には postgres() を使う）', async () => {
  const { createDb } = await import('../src/lib/server/db/client.ts');
  const { sql } = createDb(db.url, { max: 1 });
  try {
    await expect(sql`select 1 from piyolog.feed_state where last_success_at > ${new Date()}`).rejects.toThrow(/Date/);
  } finally {
    await sql.end();
  }
  await expect(db.sql`select 1 from piyolog.feed_state where last_success_at > ${new Date()}`).resolves.toBeDefined();
});
