// ホーム画面のデータ（docs/design.md 5.2.1）。チャットの「今日のまとめ」からも使う
import type postgres from 'postgres';
import { currentMedications } from '../health/summary.ts';
import { alertsFor, alertsForBackup, jstDate, sortAlerts, type Alert, type FeedStatus } from './alerts.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type Feeding = {
  type: 'BreastFeeding' | 'Formula' | 'ExpressedBreastMilk';
  at: Date;
  ml: number | null;
  leftSec: number | null;
  rightSec: number | null;
};

export type Today = {
  feedingCount: number;
  breastCount: number;
  breastSec: number | null;
  formulaMl: number | null;
  expressedMl: number | null;
  peeCount: number;
  poopCount: number;
  sleepMin: number | null;
};

export type SleepSpan = { start: Date; end: Date; ongoing: boolean };

export type ChildHome = {
  child: { id: number; displayName: string; birthDate: string | null };
  lastFormula: Feeding | null; // ミルク
  lastBreast: Feeding | null; // 母乳
  lastPee: Date | null;
  lastPoop: Date | null;
  today: Today;
  sleepBand: SleepSpan[];
  sleepingSince: Date | null;
  feed: FeedStatus | null;
  medications: { id: number; name: string; dosageNote: string | null }[]; // 服薬中（6.7.3）
};

export type HomeData = { children: ChildHome[]; alerts: Alert[] };

const DAY = 86_400_000;

export async function getHome(sql: Sql, now: Date): Promise<HomeData> {
  const children = await sql<{ id: number; display_name: string; birth_date: string | null }[]>`
    select id, display_name, birth_date::text from piyolog.children order by id
  `;
  const result: ChildHome[] = [];
  const alerts: Alert[] = [];
  for (const c of children) {
    const child = { id: c.id, displayName: c.display_name, birthDate: c.birth_date };
    const home = await childHome(sql, child, now);
    result.push(home);
    alerts.push(...alertsFor(home.feed, child, now));
  }
  const [backup] = await sql<{ ok: boolean; at: Date }[]>`select ok, at from app.system_status where key = 'backup'`;
  alerts.push(...alertsForBackup(backup ?? null, now));
  return { children: result, alerts: sortAlerts(alerts) };
}

async function childHome(sql: Sql, child: ChildHome['child'], now: Date): Promise<ChildHome> {
  const feedings = await sql<{ type: Feeding['type']; at: Date; ml: number | null; left_sec: number | null; right_sec: number | null }[]>`
    select distinct on (type) type, occurred_at as at, value_num::float8 as ml, left_sec, right_sec
    from piyolog.events
    where child_id = ${child.id} and deleted_at is null and occurred_at <= ${now}
      and type in ('BreastFeeding', 'Formula')
    order by type, occurred_at desc, event_id desc
  `;
  const latest = (type: Feeding['type']): Feeding | null => {
    const f = feedings.find((r) => r.type === type);
    return f ? { type: f.type, at: f.at, ml: f.ml, leftSec: f.left_sec, rightSec: f.right_sec } : null;
  };
  const [last] = await sql<{ pee: Date | null; poop: Date | null }[]>`
    select max(occurred_at) filter (where type = 'Pee') as pee,
           max(occurred_at) filter (where type = 'Poop') as poop
    from piyolog.events
    where child_id = ${child.id} and deleted_at is null and occurred_at <= ${now}
  `;
  const [day] = await sql<
    {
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
    select feeding_count::int, breast_count::int, breast_sec::int, formula_ml::float8, expressed_ml::float8,
           pee_count::int, poop_count::int, sleep_min::int
    from piyolog.daily_summary where child_id = ${child.id} and day = ${jstDate(now)}
  `;
  const from = new Date(now.getTime() - DAY);
  const spans = await sql<{ start_at: Date; end_at: Date | null; status: string }[]>`
    select start_at, end_at, status from piyolog.sleep_sessions
    where child_id = ${child.id} and status in ('closed', 'ongoing')
      and start_at < ${now} and (end_at is null or end_at > ${from})
    order by start_at
  `;
  const [feed] = await sql<
    {
      last_success_at: Date | null;
      last_error_code: string | null;
      consecutive_failures: number;
      url_issued_at: string | null;
      expires_on: string | null;
    }[]
  >`
    select last_success_at, last_error_code, consecutive_failures, url_issued_at::text,
           (url_issued_at + url_expires_days)::text as expires_on
    from piyolog.feed_state where child_id = ${child.id}
  `;

  const ongoing = spans.find((s) => s.status === 'ongoing');
  const medications = await currentMedications(sql, child.id, jstDate(now));
  return {
    child,
    lastFormula: latest('Formula'),
    lastBreast: latest('BreastFeeding'),
    lastPee: last?.pee ?? null,
    lastPoop: last?.poop ?? null,
    today: day
      ? {
          feedingCount: day.feeding_count,
          breastCount: day.breast_count,
          breastSec: day.breast_sec,
          formulaMl: day.formula_ml,
          expressedMl: day.expressed_ml,
          peeCount: day.pee_count,
          poopCount: day.poop_count,
          sleepMin: day.sleep_min,
        }
      : emptyToday(),
    sleepBand: spans.map((s) => ({
      start: new Date(Math.max(s.start_at.getTime(), from.getTime())),
      end: s.end_at ? new Date(Math.min(s.end_at.getTime(), now.getTime())) : now,
      ongoing: s.status === 'ongoing',
    })),
    sleepingSince: ongoing?.start_at ?? null,
    feed: feed
      ? {
          lastSuccessAt: feed.last_success_at,
          lastErrorCode: feed.last_error_code,
          consecutiveFailures: feed.consecutive_failures,
          urlIssuedAt: feed.url_issued_at,
          expiresOn: feed.expires_on,
        }
      : null,
    medications: medications.map((m) => ({
      id: m.id,
      name: String(m.name),
      dosageNote: (m.dosage_note as string | null) ?? null,
    })),
  };
}

function emptyToday(): Today {
  return {
    feedingCount: 0,
    breastCount: 0,
    breastSec: null,
    formulaMl: null,
    expressedMl: null,
    peeCount: 0,
    poopCount: 0,
    sleepMin: null,
  };
}
