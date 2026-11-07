// セッション（docs/design.md 5.1 / 5.1.1）。Cookie の値はトークン、DB にはその SHA-256 だけを置く
import type postgres from 'postgres';
import { randomToken, sha256hex } from './tokens.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export const SESSION_DAYS = 90;
const DAY = 86_400_000;
const EXTEND_AFTER_MS = 3_600_000;

export type SessionUser = { id: number; displayName: string };

export async function createSession(sql: Sql, userId: number, userAgent: string | null, now: Date): Promise<string> {
  const token = randomToken();
  await sql`
    insert into app.sessions (id, user_id, created_at, expires_at, last_seen_at, user_agent)
    values (${sha256hex(token)}, ${userId}, ${now}, ${new Date(now.getTime() + SESSION_DAYS * DAY)}, ${now}, ${userAgent})
  `;
  return token;
}

export async function validateSession(sql: Sql, token: string, now: Date): Promise<SessionUser | null> {
  const id = sha256hex(token);
  const [row] = await sql<{ user_id: number; display_name: string; last_seen_at: Date }[]>`
    select s.user_id, u.display_name, s.last_seen_at
    from app.sessions s join app.users u on u.id = s.user_id
    where s.id = ${id} and s.expires_at > ${now} and u.disabled_at is null
  `;
  if (!row) return null;
  if (now.getTime() - row.last_seen_at.getTime() >= EXTEND_AFTER_MS) {
    await sql`
      update app.sessions set last_seen_at = ${now}, expires_at = ${new Date(now.getTime() + SESSION_DAYS * DAY)}
      where id = ${id}
    `;
  }
  return { id: row.user_id, displayName: row.display_name };
}

export async function deleteSession(sql: Sql, token: string): Promise<void> {
  await sql`delete from app.sessions where id = ${sha256hex(token)}`;
}

export async function deleteExpired(sql: Sql, now: Date): Promise<void> {
  await sql`delete from app.sessions where expires_at <= ${now}`;
  await sql`delete from app.auth_challenges where expires_at <= ${now}`;
}
