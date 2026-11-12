import { z } from 'zod';

// 外枠と共通項目は厳密に、種類ごとの項目は緩く読む（docs/design.md 4.3.1）

const isoDatetime = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

const baseRecord = z.looseObject({
  event_id: z.string().min(1),
  datetime: isoDatetime,
  type: z.string().min(1),
});

const envelope = z.object({
  schema_version: z.literal(1),
  generated_at: isoDatetime,
  range: z.object({ from: isoDatetime, to: isoDatetime }),
  records: z.array(z.unknown()),
});

export type FeedEvent = {
  eventId: string;
  type: string;
  occurredAt: Date;
  valueNum: number | null;
  valueUnit: string | null;
  leftSec: number | null;
  rightSec: number | null;
  lastSide: string | null;
  footLeftCm: number | null;
  footRightCm: number | null;
  poopAmount: string | null;
  poopHardness: string | null;
  poopColor: string | null;
  memo: string | null;
  raw: Record<string, unknown>;
};

export type Feed = {
  generatedAt: Date;
  rangeFrom: Date;
  rangeTo: Date;
  events: FeedEvent[];
};

export type ParseResult = { ok: true; feed: Feed } | { ok: false; code: 'schema_mismatch' | 'parse_error' };

const POOP_AMOUNT = ['minimum', 'small', 'normal', 'large'];
const POOP_HARDNESS = ['diarrhea', 'soft', 'normal', 'hard'];
const POOP_COLOR = ['white', 'yellow', 'orange', 'brown', 'green', 'red', 'black'];
const SIDES = ['left', 'right'];

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

// 仕様上0以下は省略される。正の有限数だけを受け付ける
function positive(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

// 実データは小数の秒数で来るが、列は int なので四捨五入する
function seconds(v: unknown): number | null {
  const n = positive(v);
  return n === null ? null : Math.round(n);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function oneOf(v: unknown, allowed: string[]): string | null {
  return typeof v === 'string' && allowed.includes(v) ? v : null;
}

function normalize(raw: Record<string, unknown>, base: z.infer<typeof baseRecord>): FeedEvent {
  const value = obj(raw.value);
  const details = base.type === 'Poop' ? obj(raw.details) : null;
  const isFoot = base.type === 'Foot';
  const isBreast = base.type === 'BreastFeeding';
  const valueNum = isFoot ? null : positive(value?.value);
  return {
    eventId: base.event_id,
    type: base.type,
    occurredAt: base.datetime,
    valueNum,
    valueUnit: valueNum === null ? null : str(value?.unit),
    leftSec: isBreast ? seconds(raw.leftTime) : null,
    rightSec: isBreast ? seconds(raw.rightTime) : null,
    lastSide: isBreast ? oneOf(raw.last, SIDES) : null,
    footLeftCm: isFoot ? positive(value?.left) : null,
    footRightCm: isFoot ? positive(value?.right) : null,
    poopAmount: oneOf(details?.amount, POOP_AMOUNT),
    poopHardness: oneOf(details?.hardness, POOP_HARDNESS),
    poopColor: oneOf(details?.color, POOP_COLOR),
    memo: str(raw.memo),
    raw,
  };
}

// フィードの1レコードと同じ形のオブジェクトを正規化する（テキストの取り込みでも使う）
export function normalizeRecord(raw: Record<string, unknown>): FeedEvent | null {
  const base = baseRecord.safeParse(raw);
  return base.success ? normalize(raw, base.data) : null;
}

export function parseFeed(body: unknown): ParseResult {
  if (obj(body)?.schema_version !== 1) return { ok: false, code: 'schema_mismatch' };

  const env = envelope.safeParse(body);
  if (!env.success) return { ok: false, code: 'parse_error' };

  const events: FeedEvent[] = [];
  for (const r of env.data.records) {
    const base = baseRecord.safeParse(r);
    if (!base.success) return { ok: false, code: 'parse_error' };
    events.push(normalize(r as Record<string, unknown>, base.data));
  }

  return {
    ok: true,
    feed: {
      generatedAt: env.data.generated_at,
      rangeFrom: env.data.range.from,
      rangeTo: env.data.range.to,
      events,
    },
  };
}
