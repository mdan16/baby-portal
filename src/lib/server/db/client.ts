import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.ts';

export type Db = ReturnType<typeof createDb>['db'];

// ロールは接続情報で決まる（poller / portal / app_owner）
// drizzle(sql) は postgres.js の日時の serializer を素通しに置き換えるので、返す sql で Date を渡す生の SQL を書かない。
// 生の SQL だけを使うところ（poller・cli・portal）は postgres() を直接使う
export function createDb(url: string, options: { max?: number } = {}) {
  const sql = postgres(url, { max: options.max ?? 5, onnotice: () => {} });
  return { sql, db: drizzle(sql, { schema }) };
}
