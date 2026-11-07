import { resolve } from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client.ts';

export const ROLE_PASSWORD_ENV = {
  poller: 'POLLER_PASSWORD',
  portal: 'PORTAL_PASSWORD',
  backup: 'BACKUP_PASSWORD',
} as const;

export async function runMigrations(
  url: string,
  options: { migrationsFolder?: string; passwords?: Partial<Record<keyof typeof ROLE_PASSWORD_ENV, string>> } = {},
) {
  const { sql, db } = createDb(url, { max: 1 });
  try {
    await migrate(db, {
      // 作業ディレクトリ（リポジトリ直下・コンテナの /app）の drizzle/ を使う
      migrationsFolder: options.migrationsFolder ?? resolve('drizzle'),
    });
    for (const [role, password] of Object.entries(options.passwords ?? {})) {
      if (!password) continue;
      // 値は format('%L') でエスケープし、ログには出さない
      const [row] = await sql<{ stmt: string }[]>`select format('alter role %I password %L', ${role}::text, ${password}::text) as stmt`;
      await sql.unsafe(row!.stmt);
    }
  } finally {
    await sql.end();
  }
}
