// portal のプロセスで共有する DB 接続と RP の設定（SvelteKit からだけ使う）
import postgres from 'postgres';
import { relyingParty, type RelyingParty } from '../auth/webauthn.ts';
import { createLogger } from '../log.ts';
import { config } from './config.ts';

let sql: postgres.Sql | undefined;
let party: RelyingParty | undefined;

export function db(): postgres.Sql {
  // drizzle を通さない（Date を渡す生の SQL を使うため。db/client.ts の注意を参照）
  sql ??= postgres(config().DATABASE_URL, { max: 5, onnotice: () => {} });
  return sql;
}

export function rp(): RelyingParty {
  party ??= relyingParty(config().PORTAL_ORIGIN);
  return party;
}

export const log = createLogger();
