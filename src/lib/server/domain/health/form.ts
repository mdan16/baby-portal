// フォームの値の変換（docs/design.md 6.7.2）
import { createSchema, KINDS, type Kind } from './kinds.ts';
import { parse } from './write.ts';

// 全項目を文字列で取り出す（無い項目は空）
export function formValues(kind: Kind, fd: FormData): Record<string, string> {
  return Object.fromEntries(KINDS[kind].fields.map((f) => [f.key, String(fd.get(f.key) ?? '')]));
}

// 画面に入れておく値（今の行 → 文字列）
export function rowToValues(kind: Kind, row: Record<string, unknown> | null): Record<string, string> {
  return Object.fromEntries(
    KINDS[kind].fields.map((f) => {
      const v = row?.[f.key];
      return [f.key, v === null || v === undefined ? '' : Array.isArray(v) ? v.join('、') : String(v)];
    }),
  );
}

// 全項目を作成用のスキーマで整えて今の行と比べ、変わった項目だけを返す（検証に失敗すると InvalidRecord）
export function changedFields(kind: Kind, current: Record<string, unknown>, values: Record<string, string>) {
  const next = parse(createSchema(kind), values);
  return Object.fromEntries(
    KINDS[kind].fields
      .filter((f) => JSON.stringify(current[f.key] ?? null) !== JSON.stringify(next[f.key] ?? null))
      .map((f) => [f.key, next[f.key]]),
  );
}
