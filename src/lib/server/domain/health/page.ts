// 健康記録の画面で共通に使う、種類の解決（docs/design.md 6.7.2）
import { error } from '@sveltejs/kit';
import { isKind, KINDS, KIND_NAMES, type Kind } from './kinds.ts';

export function kindParam(v: string | null | undefined): Kind {
  if (v === null || v === undefined) return 'condition';
  if (!isKind(v)) error(404, '記録の種類が見つかりません');
  return v;
}

export const kindTabs = KIND_NAMES.map((k) => ({ kind: k, label: KINDS[k].label }));
