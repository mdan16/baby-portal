// 画面で共通に使う、子どもの解決（docs/design.md 5.2.4・6.7.2）
import { error } from '@sveltejs/kit';
import type postgres from 'postgres';

type Sql = postgres.Sql | postgres.TransactionSql;

export type Child = { id: number; displayName: string };

export async function listChildren(sql: Sql): Promise<Child[]> {
  return sql<Child[]>`select id, display_name as "displayName" from piyolog.children order by id`;
}

// child が無ければ最初の子ども。子どもがいなければ null
export async function resolveChild(sql: Sql, v: string | null) {
  const children = await listChildren(sql);
  const child = v === null ? children[0] : children.find((c) => String(c.id) === v);
  if (v !== null && !child) error(404, '子どもが見つかりません');
  return { children, child: child ?? null };
}
