// ぴよログの記録の一覧の読み取り（docs/design.md 5.2.4）。タイムライン（5.2.5）も eventRows を使う
import type postgres from 'postgres';
import type { EventValues } from '../../../format.ts';
import { addDays, addMonths, jstDateOf, jstStartOf } from '../time.ts';
import type { Today } from './home.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type Source = 'text' | 'feed';

export type Sleep = { status: 'closed' | 'too_long' | 'ongoing' | 'unpaired' | 'start_unknown'; durationMin: number | null };

export type EventRow = EventValues & {
  eventId: string;
  at: Date;
  memo: string | null;
  raw: unknown;
  source: Source;
  sleep: Sleep | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  contentChangedAt: Date | null;
  deletedAt: Date | null;
};

export type ImportStatus = {
  text: { count: number; first: string; last: string } | null;
  feed: { count: number; first: string; last: string } | null;
  lastSuccessAt: Date | null;
  boundary: Date | null; // 成功した取得の最も古い range_from
};

// テキストのエクスポートから取り込んだ行は event_id が text: で始まる（4.2.3）
const sourceOf = (eventId: string): Source => (eventId.startsWith('text:') ? 'text' : 'feed');

export async function importStatus(sql: Sql, childId: number): Promise<ImportStatus> {
  const rows = await sql<{ text: boolean; count: number; first: string; last: string }[]>`
    select starts_with(event_id, 'text:') as text, count(*)::int as count,
           min((occurred_at at time zone 'Asia/Tokyo')::date)::text as first,
           max((occurred_at at time zone 'Asia/Tokyo')::date)::text as last
    from piyolog.events where child_id = ${childId} and deleted_at is null
    group by 1
  `;
  const [state] = await sql<{ last_success_at: Date | null }[]>`
    select last_success_at from piyolog.feed_state where child_id = ${childId}
  `;
  const [b] = await sql<{ boundary: Date | null }[]>`
    select min(range_from) as boundary from piyolog.feed_fetches where child_id = ${childId} and error_code is null
  `;
  const pick = (text: boolean) => {
    const r = rows.find((x) => x.text === text);
    return r ? { count: r.count, first: r.first, last: r.last } : null;
  };
  return { text: pick(true), feed: pick(false), lastSuccessAt: state?.last_success_at ?? null, boundary: b?.boundary ?? null };
}

// 削除していない記録の、いちばん古い JST の日。無ければ null
export async function firstDay(sql: Sql, childId: number): Promise<string | null> {
  const [r] = await sql<{ at: Date }[]>`
    select occurred_at as at from piyolog.events
    where child_id = ${childId} and deleted_at is null order by occurred_at limit 1
  `;
  return r ? jstDateOf(r.at) : null;
}

// daily_summary の期間（JST の日付、両端を含む）。ホームの「今日」と同じ形
export async function summaries(sql: Sql, childId: number, from: string, to: string): Promise<Map<string, Today>> {
  const rows = await sql<
    {
      day: string;
      feeding_count: number;
      breast_count: number;
      breast_sec: number | null;
      formula_ml: number | null;
      expressed_ml: number | null;
      pee_count: number;
      poop_count: number;
      sleep_min: number | null;
    }[]
  >`
    select day::text, feeding_count::int, breast_count::int, breast_sec::int, formula_ml::float8, expressed_ml::float8,
           pee_count::int, poop_count::int, sleep_min::int
    from piyolog.daily_summary where child_id = ${childId} and day between ${from} and ${to}
  `;
  return new Map(
    rows.map((d) => [
      d.day,
      {
        feedingCount: d.feeding_count,
        breastCount: d.breast_count,
        breastSec: d.breast_sec,
        formulaMl: d.formula_ml,
        expressedMl: d.expressed_ml,
        peeCount: d.pee_count,
        poopCount: d.poop_count,
        sleepMin: d.sleep_min,
      },
    ]),
  );
}

export type MonthDay = { day: string; count: number; textCount: number; feedCount: number; summary: Today | null };

export type Month = {
  days: MonthDay[]; // 新しい日が上
  prevMonth: string | null;
  nextMonth: string | null;
};

// その月のうち、最初の記録の日から今日（JST）までを1日ずつ。記録の無い日は件数 0
export async function monthDays(sql: Sql, childId: number, month: string, now: Date): Promise<Month> {
  const first = await firstDay(sql, childId);
  const today = jstDateOf(now);
  const thisMonth = today.slice(0, 7);
  const nextMonth = month < thisMonth ? addMonths(month, 1) : null;
  if (first === null) return { days: [], prevMonth: null, nextMonth: null };
  const prevMonth = month > first.slice(0, 7) ? addMonths(month, -1) : null;

  const from = [first, `${month}-01`].sort().at(-1)!;
  const to = [today, addDays(`${addMonths(month, 1)}-01`, -1)].sort()[0]!;
  if (from > to) return { days: [], prevMonth, nextMonth };

  const counts = await sql<{ day: string; text_count: number; feed_count: number }[]>`
    select (occurred_at at time zone 'Asia/Tokyo')::date::text as day,
           count(*) filter (where starts_with(event_id, 'text:'))::int as text_count,
           count(*) filter (where not starts_with(event_id, 'text:'))::int as feed_count
    from piyolog.events
    where child_id = ${childId} and deleted_at is null
      and occurred_at >= ${jstStartOf(from)} and occurred_at < ${jstStartOf(addDays(to, 1))}
    group by 1
  `;
  const byDay = new Map(counts.map((c) => [c.day, c]));
  const sums = await summaries(sql, childId, from, to);
  const days: MonthDay[] = [];
  for (let d = to; d >= from; d = addDays(d, -1)) {
    const c = byDay.get(d);
    const textCount = c?.text_count ?? 0;
    const feedCount = c?.feed_count ?? 0;
    days.push({ day: d, count: textCount + feedCount, textCount, feedCount, summary: sums.get(d) ?? null });
  }
  return { days, prevMonth, nextMonth };
}

export type EventFilter = { types?: string[]; exceptTypes?: string[]; includeDeleted: boolean };

// 期間（JST の日付、両端を含む）の記録。時刻の古い順、同じ時刻は event_id の順（ビューと同じ）
export async function eventRows(sql: Sql, childId: number, fromDay: string, toDay: string, f: EventFilter): Promise<EventRow[]> {
  const rows = await sql<
    {
      event_id: string;
      type: string;
      occurred_at: Date;
      value_num: number | null;
      value_unit: string | null;
      left_sec: number | null;
      right_sec: number | null;
      last_side: string | null;
      foot_left_cm: number | null;
      foot_right_cm: number | null;
      poop_amount: string | null;
      poop_hardness: string | null;
      poop_color: string | null;
      memo: string | null;
      raw: unknown;
      first_seen_at: Date;
      last_seen_at: Date;
      content_changed_at: Date | null;
      deleted_at: Date | null;
      sleep_status: Sleep['status'] | null;
      duration_min: number | null;
    }[]
  >`
    select e.event_id, e.type, e.occurred_at, e.value_num::float8, e.value_unit, e.left_sec, e.right_sec, e.last_side,
           e.foot_left_cm::float8, e.foot_right_cm::float8, e.poop_amount, e.poop_hardness, e.poop_color, e.memo, e.raw,
           e.first_seen_at, e.last_seen_at, e.content_changed_at, e.deleted_at,
           s.status as sleep_status, s.duration_min
    from piyolog.events e
    left join piyolog.sleep_sessions s
      on s.child_id = e.child_id and s.sleep_event_id = e.event_id and e.type in ('Sleep', 'WakeUp')
    where e.child_id = ${childId}
      and e.occurred_at >= ${jstStartOf(fromDay)} and e.occurred_at < ${jstStartOf(addDays(toDay, 1))}
      ${f.includeDeleted ? sql`` : sql`and e.deleted_at is null`}
      ${f.types ? sql`and e.type = any(${f.types})` : sql``}
      ${f.exceptTypes ? sql`and not (e.type = any(${f.exceptTypes}))` : sql``}
    order by e.occurred_at, e.event_id
  `;
  return rows.map((r) => ({
    eventId: r.event_id,
    type: r.type,
    at: r.occurred_at,
    valueNum: r.value_num,
    valueUnit: r.value_unit,
    leftSec: r.left_sec,
    rightSec: r.right_sec,
    lastSide: r.last_side,
    footLeftCm: r.foot_left_cm,
    footRightCm: r.foot_right_cm,
    poopAmount: r.poop_amount,
    poopHardness: r.poop_hardness,
    poopColor: r.poop_color,
    memo: r.memo,
    raw: r.raw,
    source: sourceOf(r.event_id),
    sleep: r.sleep_status ? { status: r.sleep_status, durationMin: r.duration_min } : null,
    firstSeenAt: r.first_seen_at,
    lastSeenAt: r.last_seen_at,
    contentChangedAt: r.content_changed_at,
    deletedAt: r.deleted_at,
  }));
}

export type DayRecords = {
  rows: EventRow[];
  typeCounts: { type: string; count: number }[]; // 削除していない記録だけ。多い順
  total: number;
  prevDay: string | null;
  nextDay: string | null;
  summary: Today | null;
};

export async function dayRecords(
  sql: Sql,
  childId: number,
  date: string,
  o: { type: string | null; includeDeleted: boolean },
): Promise<DayRecords> {
  const all = await eventRows(sql, childId, date, date, { includeDeleted: o.includeDeleted });
  const counts = new Map<string, number>();
  for (const r of all) if (!r.deletedAt) counts.set(r.type, (counts.get(r.type) ?? 0) + 1);
  const [near] = await sql<{ prev: Date | null; next: Date | null }[]>`
    select
      (select max(occurred_at) from piyolog.events
       where child_id = ${childId} and deleted_at is null and occurred_at < ${jstStartOf(date)}) as prev,
      (select min(occurred_at) from piyolog.events
       where child_id = ${childId} and deleted_at is null and occurred_at >= ${jstStartOf(addDays(date, 1))}) as next
  `;
  const sums = await summaries(sql, childId, date, date);
  return {
    rows: o.type === null ? all : all.filter((r) => r.type === o.type),
    typeCounts: [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    total: [...counts.values()].reduce((a, b) => a + b, 0),
    prevDay: near?.prev ? jstDateOf(near.prev) : null,
    nextDay: near?.next ? jstDateOf(near.next) : null,
    summary: sums.get(date) ?? null,
  };
}
