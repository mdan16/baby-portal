// 健康記録の種類の定義（docs/design.md 6.7.1）。画面のフォーム・チャットのツール・ドメイン関数が同じ定義を使う
import { z } from 'zod';

export const KIND_NAMES = ['condition', 'visit', 'medication', 'allergy', 'vaccination', 'note'] as const;
export type Kind = (typeof KIND_NAMES)[number];

export type Field = {
  key: string; // 列名
  label: string;
  type: 'text' | 'longtext' | 'date' | 'int' | 'enum' | 'tags' | 'ref';
  required?: boolean;
  options?: readonly { value: string; label: string }[];
  ref?: Kind;
};

export type KindDef = {
  table: string;
  label: string;
  fields: readonly Field[];
  orderBy: string; // 一覧の並び（新しい順）に使う日付の列
  title: string; // 見出しにする列
};

const CERTAINTY = [
  { value: 'diagnosed', label: '診断あり' },
  { value: 'suspected', label: '疑い' },
] as const;

export const KINDS: Record<Kind, KindDef> = {
  condition: {
    table: 'conditions',
    label: '既往歴',
    orderBy: 'onset_date',
    title: 'name',
    fields: [
      { key: 'name', label: '病名・症状', type: 'text', required: true },
      { key: 'onset_date', label: 'はじまった日', type: 'date' },
      {
        key: 'status',
        label: '状態',
        type: 'enum',
        options: [
          { value: 'treating', label: '治療中' },
          { value: 'observing', label: '経過観察' },
          { value: 'resolved', label: '治った' },
        ],
      },
      { key: 'certainty', label: '確かさ', type: 'enum', options: CERTAINTY },
      { key: 'resolved_date', label: '治った日', type: 'date' },
      { key: 'notes', label: 'メモ', type: 'longtext' },
    ],
  },
  visit: {
    table: 'visits',
    label: '受診',
    orderBy: 'visit_date',
    title: 'facility',
    fields: [
      { key: 'visit_date', label: '受診日', type: 'date', required: true },
      { key: 'facility', label: '病院', type: 'text' },
      { key: 'reason', label: '受診の理由', type: 'longtext' },
      { key: 'diagnosis', label: '診断', type: 'longtext' },
      { key: 'instructions', label: '医師の指示', type: 'longtext' },
      { key: 'condition_id', label: '関係する既往歴', type: 'ref', ref: 'condition' },
    ],
  },
  medication: {
    table: 'medications',
    label: '薬',
    orderBy: 'start_date',
    title: 'name',
    fields: [
      { key: 'name', label: '薬の名前', type: 'text', required: true },
      { key: 'start_date', label: '飲みはじめ', type: 'date' },
      { key: 'end_date', label: '飲み終わり', type: 'date' },
      { key: 'dosage_note', label: '飲み方', type: 'longtext' },
      { key: 'visit_id', label: '処方された受診', type: 'ref', ref: 'visit' },
    ],
  },
  allergy: {
    table: 'allergies',
    label: 'アレルギー',
    orderBy: 'confirmed_date',
    title: 'target',
    fields: [
      { key: 'target', label: '原因', type: 'text', required: true },
      { key: 'reaction', label: '出た症状', type: 'longtext' },
      { key: 'certainty', label: '確かさ', type: 'enum', options: CERTAINTY },
      { key: 'confirmed_date', label: '分かった日', type: 'date' },
    ],
  },
  vaccination: {
    table: 'vaccinations',
    label: '予防接種',
    orderBy: 'vaccinated_on',
    title: 'vaccine_name',
    fields: [
      { key: 'vaccinated_on', label: '接種日', type: 'date', required: true },
      { key: 'vaccine_name', label: 'ワクチン', type: 'text', required: true },
      { key: 'dose_number', label: '何回目', type: 'int' },
      { key: 'reaction_note', label: '副反応', type: 'longtext' },
    ],
  },
  note: {
    table: 'notes',
    label: 'メモ',
    orderBy: 'note_date',
    title: 'body',
    fields: [
      { key: 'body', label: '内容', type: 'longtext', required: true },
      { key: 'note_date', label: '日付', type: 'date' },
      { key: 'tags', label: 'タグ', type: 'tags' },
    ],
  },
};

export function isKind(v: unknown): v is Kind {
  return typeof v === 'string' && (KIND_NAMES as readonly string[]).includes(v);
}

const MAX_TEXT = 2000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// 空白だけの文字列は「言われていない」として NULL にする
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const digitsToNumber = (v: unknown) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v);

function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function valueSchema(f: Field): z.ZodType {
  const required = { error: `${f.label}を入力してください` };
  switch (f.type) {
    case 'text':
    case 'longtext':
      return z.string(required).trim().max(MAX_TEXT, `${f.label}は${MAX_TEXT}文字までです`);
    case 'date':
      return z
        .string(required)
        .trim()
        .refine((s) => DATE.test(s) && isRealDate(s), `${f.label}は YYYY-MM-DD の日付で指定してください`);
    case 'int':
      return z.preprocess(digitsToNumber, z.number({ error: `${f.label}は1〜99の数で指定してください` }).int().min(1).max(99));
    case 'enum':
      return z.enum(f.options!.map((o) => o.value) as [string, ...string[]], {
        error: `${f.label}は${f.options!.map((o) => o.label).join('・')}から選んでください`,
      });
    case 'tags':
      return z.preprocess(
        (v) => (typeof v === 'string' ? v.split(/[,、\s]+/) : v),
        z
          .array(z.string().trim().max(50, `${f.label}は1つ50文字までです`), required)
          .max(20, `${f.label}は20個までです`)
          .transform((a) => [...new Set(a.filter((t) => t !== ''))]),
      );
    case 'ref':
      return z.preprocess(digitsToNumber, z.number({ error: `${f.label}の指定が正しくありません` }).int().positive());
  }
}

function fieldSchema(f: Field, mode: 'create' | 'update'): z.ZodType {
  const base = valueSchema(f);
  if (f.required) return z.preprocess(blankToNull, base);
  const nullable = z.preprocess(blankToNull, base.nullable());
  return mode === 'create' ? nullable.optional().transform((v) => v ?? null) : nullable;
}

// 作成用：必須の項目が要る。書かれていない項目は NULL
export function createSchema(kind: Kind) {
  const shape = Object.fromEntries(KINDS[kind].fields.map((f) => [f.key, fieldSchema(f, 'create')]));
  return z.strictObject(shape, { error: (i) => (i.code === 'unrecognized_keys' ? `知らない項目があります：${i.keys.join('、')}` : undefined) });
}

// 訂正用：変える項目だけ。必須の項目を空にはできない
export function updateSchema(kind: Kind) {
  const shape = Object.fromEntries(KINDS[kind].fields.map((f) => [f.key, fieldSchema(f, 'update').optional()]));
  return z
    .strictObject(shape, { error: (i) => (i.code === 'unrecognized_keys' ? `知らない項目があります：${i.keys.join('、')}` : undefined) })
    .refine((o) => Object.values(o).some((v) => v !== undefined), '変更する項目がありません');
}

export function refFields(kind: Kind): Field[] {
  return KINDS[kind].fields.filter((f) => f.type === 'ref');
}
