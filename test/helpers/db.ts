// テストファイルごとに一時DBを作り、終わったら消す
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { runMigrations } from '../../src/lib/server/db/migrate.ts';

export type TempDb = {
  url: string;
  sql: postgres.Sql;
  drop: () => Promise<void>;
};

export async function createTempDb(options: { migrate?: boolean } = {}): Promise<TempDb> {
  const adminUrl = process.env.TEST_DATABASE_URL!;
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  if (options.migrate ?? true) await runMigrations(url.toString());
  const sql = postgres(url.toString(), { max: 4, onnotice: () => {} });

  return {
    url: url.toString(),
    sql,
    drop: async () => {
      await sql.end();
      const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
      await admin.unsafe(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}
