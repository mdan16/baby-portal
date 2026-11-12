// チャットの読み取りツール（docs/design.md 6.0.2）。入力は zod、結果は JSON にできる値
import type postgres from 'postgres';
import { z } from 'zod';
import { addDays, daysBetween, jstDateOf, jstIso, jstStartOf } from '../time.ts';
import { HEALTH_READ_TOOLS } from '../health/tools.ts';
import { alertsFor } from './alerts.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type ToolContext = { sql: Sql; now: Date; shareMemo: boolean };

export type ReadTool = {
  name: string;
  description: string;
  input: z.ZodType;
  progress: string;
  run: (ctx: ToolContext, input: never) => Promise<unknown>;
};

// Claude が直して呼び直せるよう、理由を結果として返す
export class ToolInputError extends Error {}

const MAX_DAYS = 31;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD').describe('JST の日付（YYYY-MM-DD）');
const range = z.object({
  from: date.describe('開始日（JST、YYYY-MM-DD、この日を含む）'),
  to: date.describe('終了日（JST、YYYY-MM-DD、この日を含む）'),
});

function checkRange(r: { from: string; to: string }): { start: Date; end: Date } {
  const days = daysBetween(r.from, r.to);
  if (Number.isNaN(days) || days < 0) throw new ToolInputError('from は to 以前の日付にしてください');
  if (days >= MAX_DAYS) throw new ToolInputError(`期間は最大${MAX_DAYS}日です`);
  return { start: jstStartOf(r.from), end: jstStartOf(addDays(r.to, 1)) };
}

async function children(sql: Sql) {
  return sql<{ id: number; name: string }[]>`select id, display_name as name from piyolog.children order by id`;
}

// 子どもごとにまとめる
async function perChild<T>(sql: Sql, f: (childId: number) => Promise<T>) {
  const out: ({ child: string } & T)[] = [];
  for (const c of await children(sql)) out.push({ child: c.name, ...(await f(c.id)) });
  return out;
}

const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const minutes = (sec: number | null) => (sec === null ? null : Math.round(sec / 6) / 10);

type DayRow = {
  feeding_count: number;
  breast_count: number;
  breast_sec: number | null;
  formula_ml: number | null;
  expressed_ml: number | null;
  pee_count: number;
  poop_count: number;
  sleep_min: number | null;
  max_temperature: number | null;
};

function day(row: DayRow | undefined) {
  if (!row) return null; // 記録が1件もない日
  return {
    feeding_count: row.feeding_count,
    breast_count: row.breast_count,
    breast_min: minutes(row.breast_sec),
    formula_ml: row.formula_ml,
    expressed_ml: row.expressed_ml,
    pee_count: row.pee_count,
    poop_count: row.poop_count,
    sleep_min: row.sleep_min,
    max_temperature: row.max_temperature,
  };
}

async function dailyRows(sql: Sql, childId: number, from: string, to: string) {
  return sql<(DayRow & { day: string })[]>`
    select day::text, feeding_count::int, breast_count::int, breast_sec::int, formula_ml::float8, expressed_ml::float8,
           pee_count::int, poop_count::int, sleep_min::int, max_temperature::float8
    from piyolog.daily_summary where child_id = ${childId} and day between ${from} and ${to} order by day
  `;
}

const GROWTH = {
  weight: 'Weight',
  height: 'Height',
  head: 'Head',
  chest: 'Chest',
  temperature: 'Temperature',
} as const;

export const READ_TOOLS: ReadTool[] = [
  {
    name: 'get_daily_summary',
    description:
      'ある日（JST）の、子どもごとの集計（授乳回数・ミルク量・おしっこ・うんち・睡眠の合計・最高体温）を、前日の値と一緒に返す。記録が無い日は null。',
    input: z.object({ date: date.optional().describe('JST の日付（YYYY-MM-DD）。省略すると今日') }),
    progress: '1日のまとめを調べています',
    run: async (ctx, input: { date?: string }) => {
      const d = input.date ?? jstDateOf(ctx.now);
      const prev = addDays(d, -1);
      return {
        date: d,
        children: await perChild(ctx.sql, async (id) => {
          const rows = await dailyRows(ctx.sql, id, prev, d);
          return { day: day(rows.find((r) => r.day === d)), previous_day: day(rows.find((r) => r.day === prev)) };
        }),
      };
    },
  },
  {
    name: 'get_sleep',
    description:
      '期間（JST の日付、両端を含む、最大31日）の睡眠区間と、日ごとの睡眠の合計（分）を返す。ongoing は睡眠中で end が null。',
    input: range,
    progress: '睡眠を調べています',
    run: async (ctx, input: { from: string; to: string }) => {
      const { start, end } = checkRange(input);
      return {
        from: input.from,
        to: input.to,
        children: await perChild(ctx.sql, async (id) => {
          const sessions = await ctx.sql<{ start_at: Date; end_at: Date | null; duration_min: number | null; status: string }[]>`
            select start_at, end_at, duration_min::int, status from piyolog.sleep_sessions
            where child_id = ${id} and status in ('closed', 'ongoing') and start_at >= ${start} and start_at < ${end}
            order by start_at
          `;
          const daily = await dailyRows(ctx.sql, id, input.from, input.to);
          return {
            sessions: sessions.map((s) => ({
              start: jstIso(s.start_at),
              end: s.end_at ? jstIso(s.end_at) : null,
              minutes: s.duration_min,
              status: s.status,
            })),
            daily_minutes: daily.map((r) => ({ date: r.day, minutes: r.sleep_min })),
          };
        }),
      };
    },
  },
  {
    name: 'get_feeding',
    description:
      '期間（JST の日付、両端を含む、最大31日）の授乳（BreastFeeding）・ミルク（Formula）・搾乳（ExpressedBreastMilk）の記録と、日ごとの集計を返す。量や時間が未入力なら null。',
    input: range,
    progress: '授乳とミルクを調べています',
    run: async (ctx, input: { from: string; to: string }) => {
      const { start, end } = checkRange(input);
      return {
        from: input.from,
        to: input.to,
        children: await perChild(ctx.sql, async (id) => {
          const rows = await ctx.sql<{ at: Date; type: string; ml: number | null; left_sec: number | null; right_sec: number | null }[]>`
            select occurred_at as at, type, value_num::float8 as ml, left_sec, right_sec from piyolog.events
            where child_id = ${id} and deleted_at is null and type in ('BreastFeeding', 'Formula', 'ExpressedBreastMilk')
              and occurred_at >= ${start} and occurred_at < ${end}
            order by occurred_at
          `;
          const daily = await dailyRows(ctx.sql, id, input.from, input.to);
          return {
            records: rows.map((r) => ({
              at: jstIso(r.at),
              type: r.type,
              ml: r.ml,
              left_min: minutes(r.left_sec),
              right_min: minutes(r.right_sec),
            })),
            daily: daily.map((r) => ({
              date: r.day,
              feeding_count: r.feeding_count,
              breast_count: r.breast_count,
              breast_min: minutes(r.breast_sec),
              formula_ml: r.formula_ml,
              expressed_ml: r.expressed_ml,
            })),
          };
        }),
      };
    },
  },
  {
    name: 'get_growth',
    description: '体重（kg）・身長（cm）・頭囲（cm）・胸囲（cm）・体温（℃）の測定値の推移を、新しい順に最大100件返す。',
    input: z.object({ metric: z.enum(['weight', 'height', 'head', 'chest', 'temperature']).describe('測定項目') }),
    progress: '成長の記録を調べています',
    run: async (ctx, input: { metric: keyof typeof GROWTH }) => ({
      metric: input.metric,
      children: await perChild(ctx.sql, async (id) => {
        const rows = await ctx.sql<{ at: Date; value: number; unit: string | null }[]>`
          select occurred_at as at, value_num::float8 as value, value_unit as unit from piyolog.events
          where child_id = ${id} and deleted_at is null and type = ${GROWTH[input.metric]} and value_num is not null
          order by occurred_at desc limit 100
        `;
        return { values: rows.map((r) => ({ at: jstIso(r.at), value: round1(r.value), unit: r.unit })) };
      }),
    }),
  },
  {
    name: 'get_timeline',
    description:
      '期間（JST の日付、両端を含む、最大31日）のぴよログの記録を古い順に最大200件返す。types でぴよログの種類（Sleep, WakeUp, BreastFeeding, Formula, Pee, Poop, Temperature, Bath など）に絞れる。',
    input: range.extend({
      types: z.array(z.string().min(1)).max(20).optional().describe('絞り込むぴよログの種類。省略するとすべて'),
    }),
    progress: '記録を調べています',
    run: async (ctx, input: { from: string; to: string; types?: string[] }) => {
      const { start, end } = checkRange(input);
      return {
        from: input.from,
        to: input.to,
        children: await perChild(ctx.sql, async (id) => {
          const rows = await ctx.sql<
            { at: Date; type: string; value: number | null; unit: string | null; left_sec: number | null; right_sec: number | null;
              poop_amount: string | null; poop_hardness: string | null; poop_color: string | null; memo: string | null }[]
          >`
            select occurred_at as at, type, value_num::float8 as value, value_unit as unit, left_sec, right_sec,
                   poop_amount, poop_hardness, poop_color, memo
            from piyolog.events
            where child_id = ${id} and deleted_at is null and occurred_at >= ${start} and occurred_at < ${end}
              and (${input.types ?? null}::text[] is null or type = any(${input.types ?? null}::text[]))
            order by occurred_at limit 201
          `;
          return {
            truncated: rows.length > 200,
            records: rows.slice(0, 200).map((r) => ({
              at: jstIso(r.at),
              type: r.type,
              ...(r.value === null ? {} : { value: round1(r.value), unit: r.unit }),
              ...(r.left_sec === null && r.right_sec === null ? {} : { left_min: minutes(r.left_sec), right_min: minutes(r.right_sec) }),
              ...(r.poop_amount || r.poop_hardness || r.poop_color
                ? { poop: { amount: r.poop_amount, hardness: r.poop_hardness, color: r.poop_color } }
                : {}),
              ...(ctx.shareMemo && r.memo ? { memo: r.memo } : {}),
            })),
          };
        }),
      };
    },
  },
  {
    name: 'search_memo',
    description: 'ぴよログの記録のメモから、文字列を含むものを新しい順に最大50件返す。メモを渡す設定が OFF のときは検索できない。',
    input: z.object({ query: z.string().min(1).max(50).describe('探す文字列') }),
    progress: 'メモを検索しています',
    run: async (ctx, input: { query: string }) => {
      if (!ctx.shareMemo) return { unavailable: 'メモを Claude に渡す設定が OFF です。設定画面で ON にすると検索できます。' };
      const pattern = `%${input.query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      return {
        query: input.query,
        children: await perChild(ctx.sql, async (id) => {
          const rows = await ctx.sql<{ at: Date; type: string; memo: string }[]>`
            select occurred_at as at, type, memo from piyolog.events
            where child_id = ${id} and deleted_at is null and memo ilike ${pattern}
            order by occurred_at desc limit 50
          `;
          return { records: rows.map((r) => ({ at: jstIso(r.at), type: r.type, memo: r.memo })) };
        }),
      };
    },
  },
  {
    name: 'get_feed_status',
    description: 'ぴよログからの取得の状況（最終取得時刻、止まっていないか、フィードURLの期限）を返す。',
    input: z.object({}),
    progress: 'ぴよログの取得状況を調べています',
    run: async (ctx) => {
      const rows = await ctx.sql<
        { id: number; name: string; last_success_at: Date | null; last_error_code: string | null; consecutive_failures: number | null;
          url_issued_at: string | null; expires_on: string | null }[]
      >`
        select c.id, c.display_name as name, s.last_success_at, s.last_error_code, s.consecutive_failures,
               s.url_issued_at::text, (s.url_issued_at + s.url_expires_days)::text as expires_on
        from piyolog.children c left join piyolog.feed_state s on s.child_id = c.id order by c.id
      `;
      return {
        children: rows.map((r) => {
          const feed = r.consecutive_failures === null ? null : {
            lastSuccessAt: r.last_success_at,
            lastErrorCode: r.last_error_code,
            consecutiveFailures: r.consecutive_failures,
            urlIssuedAt: r.url_issued_at,
            expiresOn: r.expires_on,
          };
          return {
            child: r.name,
            last_success: r.last_success_at ? jstIso(r.last_success_at) : null,
            url_expires_on: r.expires_on,
            alerts: alertsFor(feed, { id: r.id, displayName: r.name }, ctx.now).map((a) => a.message),
          };
        }),
      };
    },
  },
  // 健康記録（M4。既存の並びを変えないよう最後に足す）
  ...HEALTH_READ_TOOLS,
];

export type ToolOutcome = { ok: true; result: unknown } | { ok: false; error: string };

// 入力を検証してから実行する。入力の誤りは Claude に返して直させる
export async function runReadTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolOutcome> {
  const tool = READ_TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, error: `不明なツール：${name}` };
  const parsed = tool.input.safeParse(input);
  if (!parsed.success) return { ok: false, error: `入力が正しくありません：${z.prettifyError(parsed.error)}` };
  try {
    return { ok: true, result: await tool.run(ctx, parsed.data as never) };
  } catch (e) {
    if (e instanceof ToolInputError) return { ok: false, error: e.message };
    throw e;
  }
}
