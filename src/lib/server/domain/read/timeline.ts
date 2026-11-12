// タイムラインの読み取り（docs/design.md 5.2.5）。ぴよログは piyolog.ts の eventRows を使う
import type postgres from 'postgres';
import { TIMELINE_KINDS, type TimelineKind } from '../../../format.ts';
import { addDays, jstDateOf } from '../time.ts';
import type { Today } from './home.ts';
import { eventRows, firstDay, summaries, type EventRow } from './piyolog.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type HealthItem = {
  kind: 'visit' | 'medication' | 'vaccination' | 'note';
  id: number;
  day: string;
  tag: string; // 「受診」「飲みはじめ」など
  title: string;
  detail: string | null;
};

export type WeekDay = { day: string; summary: Today | null; hasHealth: boolean; inRange: boolean };

export type Timeline = {
  date: string;
  summary: Today | null;
  health: HealthItem[];
  events: EventRow[];
  week: WeekDay[]; // date を含む週の月〜日
  oldestDay: string | null; // ぴよログと健康記録のいちばん古い日
  prevDay: string | null;
  nextDay: string | null;
  prevWeek: string | null;
  nextWeek: string | null;
};

const KIND_ORDER = ['visit', 'medication', 'vaccination', 'note'] as const;

// 期間（JST の日付、両端を含む）の健康記録。日 → 種類の順 → id の順
export async function healthBetween(sql: Sql, childId: number, from: string, to: string): Promise<HealthItem[]> {
  const visits = await sql<{ id: number; day: string; facility: string | null; reason: string | null; diagnosis: string | null }[]>`
    select id, visit_date::text as day, facility, reason, diagnosis from health.visits
    where child_id = ${childId} and deleted_at is null and visit_date between ${from} and ${to}
  `;
  const meds = await sql<{ id: number; start: string | null; end: string | null; name: string; dosage_note: string | null }[]>`
    select id, start_date::text as start, end_date::text as end, name, dosage_note from health.medications
    where child_id = ${childId} and deleted_at is null
      and (start_date between ${from} and ${to} or end_date between ${from} and ${to})
  `;
  const vacs = await sql<{ id: number; day: string; vaccine_name: string; dose_number: number | null }[]>`
    select id, vaccinated_on::text as day, vaccine_name, dose_number from health.vaccinations
    where child_id = ${childId} and deleted_at is null and vaccinated_on between ${from} and ${to}
  `;
  const notes = await sql<{ id: number; day: string; body: string; tags: string[] | null }[]>`
    select id, day::text, body, tags from (
      select id, body, tags, deleted_at, child_id,
             coalesce(note_date, (created_at at time zone 'Asia/Tokyo')::date) as day
      from health.notes
    ) n
    where child_id = ${childId} and deleted_at is null and day between ${from} and ${to}
  `;

  const items: HealthItem[] = [];
  for (const v of visits) {
    const detail = [v.reason, v.diagnosis].filter((x) => x !== null).join('・');
    items.push({ kind: 'visit', id: v.id, day: v.day, tag: '受診', title: v.facility ?? '受診', detail: detail || null });
  }
  const inRange = (d: string | null): d is string => d !== null && d >= from && d <= to;
  for (const m of meds) {
    const base = { kind: 'medication' as const, id: m.id, title: m.name, detail: m.dosage_note };
    if (m.start !== null && m.start === m.end) {
      items.push({ ...base, day: m.start, tag: 'この日だけ' });
      continue;
    }
    if (inRange(m.start)) items.push({ ...base, day: m.start, tag: '飲みはじめ' });
    if (inRange(m.end)) items.push({ ...base, day: m.end, tag: '飲み終わり' });
  }
  for (const v of vacs) {
    const title = v.dose_number === null ? v.vaccine_name : `${v.vaccine_name} ${v.dose_number}回目`;
    items.push({ kind: 'vaccination', id: v.id, day: v.day, tag: '予防接種', title, detail: null });
  }
  for (const n of notes) {
    items.push({ kind: 'note', id: n.id, day: n.day, tag: 'メモ', title: n.body, detail: n.tags?.length ? n.tags.join('、') : null });
  }
  return items.sort(
    (a, b) => a.day.localeCompare(b.day) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.id - b.id,
  );
}

// ぴよログと健康記録のいちばん古い日（削除していないもの）
export async function oldestDay(sql: Sql, childId: number): Promise<string | null> {
  const [h] = await sql<{ day: string | null }[]>`
    select min(day)::text as day from (
      select min(visit_date) as day from health.visits where child_id = ${childId} and deleted_at is null
      union all
      select min(least(start_date, end_date)) from health.medications where child_id = ${childId} and deleted_at is null
      union all
      select min(vaccinated_on) from health.vaccinations where child_id = ${childId} and deleted_at is null
      union all
      select min(coalesce(note_date, (created_at at time zone 'Asia/Tokyo')::date)) from health.notes
      where child_id = ${childId} and deleted_at is null
    ) d
  `;
  const days = [await firstDay(sql, childId), h?.day ?? null].filter((d): d is string => d !== null);
  return days.length === 0 ? null : days.sort()[0]!;
}

// 分類から eventRows の条件。null ならぴよログを読まない
export function eventFilter(kinds: TimelineKind[]): { types?: string[]; exceptTypes?: string[] } | null {
  if (kinds.length === 0) return {};
  const piyolog = TIMELINE_KINDS.filter((k) => k.key !== 'health');
  if (kinds.includes('other')) {
    return { exceptTypes: piyolog.filter((k) => !kinds.includes(k.key)).flatMap((k) => k.types) };
  }
  const types = piyolog.filter((k) => kinds.includes(k.key)).flatMap((k) => k.types);
  return types.length === 0 ? null : { types };
}

// date を含む週の月曜
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = 日曜
  return addDays(date, -((dow + 6) % 7));
}

export async function timeline(sql: Sql, childId: number, date: string, kinds: TimelineKind[], now: Date): Promise<Timeline> {
  const today = jstDateOf(now);
  const oldest = await oldestDay(sql, childId);
  const monday = mondayOf(date);
  const sunday = addDays(monday, 6);

  const health = await healthBetween(sql, childId, monday, sunday);
  const sums = await summaries(sql, childId, monday, sunday);
  const filter = eventFilter(kinds);
  const events = filter === null ? [] : await eventRows(sql, childId, date, date, { ...filter, includeDeleted: false });
  const showHealth = kinds.length === 0 || kinds.includes('health');

  const inRange = (d: string) => d <= today && oldest !== null && d >= oldest;
  const week: WeekDay[] = [];
  for (let d = monday; d <= sunday; d = addDays(d, 1)) {
    const ok = inRange(d);
    week.push({ day: d, summary: ok ? (sums.get(d) ?? null) : null, hasHealth: ok && health.some((h) => h.day === d), inRange: ok });
  }

  const clamp = (d: string) => (d > today ? today : oldest !== null && d < oldest ? oldest : d);
  const next = addDays(date, 7);
  const prev = addDays(date, -7);
  return {
    date,
    summary: sums.get(date) ?? null,
    health: showHealth ? health.filter((h) => h.day === date) : [],
    events,
    week,
    oldestDay: oldest,
    prevDay: oldest !== null && addDays(date, -1) >= oldest ? addDays(date, -1) : null,
    nextDay: addDays(date, 1) <= today ? addDays(date, 1) : null,
    // その週がまるごと範囲の外なら出さない
    prevWeek: oldest !== null && addDays(mondayOf(prev), 6) >= oldest ? clamp(prev) : null,
    nextWeek: mondayOf(next) <= today ? clamp(next) : null,
  };
}
