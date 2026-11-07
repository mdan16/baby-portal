// 招待（docs/design.md 5.1）。CLI（app_owner）だけが発行する
import type postgres from 'postgres';
import { randomToken, sha256hex } from './tokens.ts';

export const INVITE_HOURS = 24;

export async function createInvite(sql: postgres.Sql, userName: string, now: Date): Promise<{ token: string; expiresAt: Date } | null> {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + INVITE_HOURS * 3_600_000);
  const rows = await sql`
    insert into app.invites (token_hash, user_id, created_at, expires_at)
    select ${sha256hex(token)}, id, ${now}, ${expiresAt} from app.users where name = ${userName} and disabled_at is null
  `;
  return rows.count === 0 ? null : { token, expiresAt };
}
