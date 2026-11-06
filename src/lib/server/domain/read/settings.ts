// 設定画面のデータ（docs/design.md 6.0.5）
import type postgres from 'postgres';
import { jstDateOf, jstStartOf } from '../time.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

// JST の今月の利用額（USD）
export async function monthlyCost(sql: Sql, now: Date): Promise<{ month: string; usd: number }> {
  const month = jstDateOf(now).slice(0, 7);
  const start = jstStartOf(`${month}-01`);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const next = jstStartOf(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, '0')}-01`);
  const [row] = await sql<{ usd: number }[]>`
    select coalesce(sum(cost_usd), 0)::float8 as usd from app.api_usage where at >= ${start} and at < ${next}
  `;
  return { month, usd: row!.usd };
}

export async function ownPasskeys(sql: Sql, userId: number) {
  const rows = await sql<{ device_label: string | null; created_at: Date; last_used_at: Date | null }[]>`
    select device_label, created_at, last_used_at from app.passkeys
    where user_id = ${userId} and revoked_at is null order by created_at
  `;
  return rows.map((r) => ({ label: r.device_label ?? '不明な端末', createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}

export async function setShareMemo(sql: Sql, value: boolean, userId: number, now: Date) {
  await sql`
    insert into app.settings (key, value, updated_by, updated_at) values ('share_memo_with_ai', ${sql.json(value)}, ${userId}, ${now})
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `;
}
