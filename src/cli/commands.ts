import type postgres from 'postgres';
import { createInvite } from '../lib/server/auth/invite.ts';
import { importTextExport, type ImportCounts } from '../lib/server/piyolog/import.ts';
import { parseTextExport } from '../lib/server/piyolog/text-export.ts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CliError extends Error {}

function date(value: string | undefined, name: string): string | null {
  if (value === undefined) return null;
  if (!DATE.test(value) || Number.isNaN(Date.parse(value))) throw new CliError(`${name} は YYYY-MM-DD で指定してください`);
  return value;
}

export async function childAdd(sql: postgres.Sql, o: { slug?: string; name?: string; birthDate?: string }) {
  if (!o.slug || !/^[a-z0-9-]+$/.test(o.slug)) throw new CliError('--slug は英小文字・数字・ハイフンで指定してください');
  if (!o.name) throw new CliError('--name を指定してください');
  const birthDate = date(o.birthDate, '--birth-date');
  return sql.begin(async (tx) => {
    const [child] = await tx<{ id: number }[]>`
      insert into piyolog.children (slug, display_name, birth_date) values (${o.slug!}, ${o.name!}, ${birthDate})
      returning id
    `;
    await tx`insert into piyolog.feed_state (child_id) values (${child!.id})`;
    return child!;
  });
}

export async function feedRotated(sql: postgres.Sql, o: { child?: string; issuedAt?: string }) {
  if (!o.child) throw new CliError('--child を指定してください');
  const issuedAt = date(o.issuedAt, '--issued-at');
  if (!issuedAt) throw new CliError('--issued-at を指定してください');
  const updated = await sql`
    insert into piyolog.feed_state (child_id, url_issued_at)
    select id, ${issuedAt} from piyolog.children where slug = ${o.child}
    on conflict (child_id) do update set
      url_issued_at = excluded.url_issued_at,
      consecutive_failures = 0, next_allowed_at = null, last_error_code = null
  `;
  if (updated.count === 0) throw new CliError(`子ども ${o.child} が登録されていません`);
}

export type FeedStatusRow = {
  slug: string;
  period: string;
  url_issued_at: string | null;
  expires_on: string | null;
  last_success_at: Date | null;
  last_error_code: string | null;
  consecutive_failures: number;
  next_allowed_at: Date | null;
  last_records: number | null;
};

export async function feedStatus(sql: postgres.Sql): Promise<FeedStatusRow[]> {
  return sql<FeedStatusRow[]>`
    select c.slug, s.period, s.url_issued_at::text,
           (s.url_issued_at + s.url_expires_days)::text as expires_on,
           s.last_success_at, s.last_error_code, s.consecutive_failures, s.next_allowed_at,
           (select n_records from piyolog.feed_fetches f
             where f.child_id = c.id and f.error_code is null order by id desc limit 1) as last_records
    from piyolog.children c left join piyolog.feed_state s on s.child_id = c.id
    order by c.id
  `;
}

export async function userAdd(sql: postgres.Sql, o: { name?: string; displayName?: string }) {
  if (!o.name || !/^[a-z0-9-]+$/.test(o.name)) throw new CliError('--name は英小文字・数字・ハイフンで指定してください');
  if (!o.displayName) throw new CliError('--display-name を指定してください');
  const [user] = await sql<{ id: number }[]>`
    insert into app.users (name, display_name) values (${o.name}, ${o.displayName})
    on conflict (name) do nothing returning id
  `;
  if (!user) throw new CliError(`ユーザー ${o.name} は既にいます`);
  return user;
}

// 招待の URL（origin が無ければパスだけ）。トークンは画面に一度だけ出す
export async function invite(sql: postgres.Sql, o: { user?: string; origin?: string }, now = new Date()) {
  if (!o.user) throw new CliError('--user を指定してください');
  const created = await createInvite(sql, o.user, now);
  if (!created) throw new CliError(`ユーザー ${o.user} がいないか、無効になっています`);
  const path = `/auth/invite/${created.token}`;
  return { url: o.origin ? new URL(path, o.origin).toString() : path, expiresAt: created.expiresAt };
}

class DryRun extends Error {
  constructor(readonly counts: ImportCounts) {
    super('dry run');
  }
}

// テキストのエクスポートを取り込む。dryRun ならロールバックして件数だけ返す
export async function piyologImport(
  sql: postgres.Sql,
  o: { child?: string; text: string; dryRun?: boolean },
  now = new Date(),
): Promise<ImportCounts> {
  if (!o.child) throw new CliError('--child を指定してください');
  const parsed = parseTextExport(o.text);
  if (!parsed.ok) throw new CliError(`${parsed.line} 行目：${parsed.message}`);
  if (parsed.export.events.length === 0) throw new CliError('記録がありません（標準入力にファイルを渡してください）');
  const [child] = await sql<{ id: number }[]>`select id from piyolog.children where slug = ${o.child}`;
  if (!child) throw new CliError(`子ども ${o.child} が登録されていません`);
  try {
    return await sql.begin(async (tx) => {
      const counts = await importTextExport(tx, child.id, parsed.export, now);
      if (o.dryRun) throw new DryRun(counts);
      return counts;
    });
  } catch (e) {
    if (e instanceof DryRun) return e.counts;
    throw e;
  }
}
