// 健康記録の画面で共通に使う、種類と子どもの解決（docs/design.md 6.7.2）
import { error } from '@sveltejs/kit';
import type postgres from 'postgres';
import { isKind, KINDS, KIND_NAMES, type Kind } from './kinds.ts';
import { listChildren } from './read.ts';

export function kindParam(v: string | null | undefined): Kind {
  if (v === null || v === undefined) return 'condition';
  if (!isKind(v)) error(404, '記録の種類が見つかりません');
  return v;
}

// child が無ければ最初の子ども。子どもがいなければ null
export async function resolveChild(sql: postgres.Sql, v: string | null) {
  const children = await listChildren(sql);
  const child = v === null ? children[0] : children.find((c) => String(c.id) === v);
  if (v !== null && !child) error(404, '子どもが見つかりません');
  return { children, child: child ?? null };
}

export const kindTabs = KIND_NAMES.map((k) => ({ kind: k, label: KINDS[k].label }));
