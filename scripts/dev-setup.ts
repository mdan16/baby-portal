// compose の setup（docs/design.md 2.1.1）：マイグレーション → 開発用ユーザー → パスキーが無ければ招待を表示 → 子どもの登録
import postgres from 'postgres';
import { childAdd, invite, userAdd } from '../src/cli/commands.ts';
import { ROLE_PASSWORD_ENV, runMigrations } from '../src/lib/server/db/migrate.ts';

const url = process.env.DATABASE_URL;
const origin = process.env.PORTAL_ORIGIN;
if (!url || !origin) {
  console.error('DATABASE_URL と PORTAL_ORIGIN を指定してください');
  process.exit(1);
}

const passwords = Object.fromEntries(
  Object.entries(ROLE_PASSWORD_ENV).map(([role, env]) => [role, process.env[env]]),
);
await runMigrations(url, { passwords });

const name = 'dev';
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  // PIYOLOG_FEED_URL_<SLUG> ごとに、いなければ登録する（既にいる子どもは変えない）
  for (const key of Object.keys(process.env).sort()) {
    const m = /^PIYOLOG_FEED_URL_([A-Z0-9_]+)$/.exec(key);
    if (!m || !process.env[key]) continue;
    const slug = m[1]!.toLowerCase().replaceAll('_', '-');
    const [child] = await sql`select 1 from piyolog.children where slug = ${slug}`;
    if (child) continue;
    await childAdd(sql, { slug, name: process.env[`DEV_CHILD_NAME_${m[1]}`] || slug });
    console.log(`子ども ${slug} を登録しました`);
  }

  const [user] = await sql<{ id: number }[]>`select id from app.users where name = ${name}`;
  if (!user) await userAdd(sql, { name, displayName: '開発' });
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from app.passkeys p join app.users u on u.id = p.user_id where u.name = ${name}
  `;
  if (row?.count === 0) {
    const created = await invite(sql, { user: name, origin });
    console.log(`パスキーを登録してください（${created.expiresAt.toISOString()} まで）：\n${created.url}`);
  } else {
    console.log(`登録済みです。${origin} を開いてください`);
  }
} finally {
  await sql.end();
}
