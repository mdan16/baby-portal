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
