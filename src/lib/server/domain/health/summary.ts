// 受診用サマリー（docs/design.md 6.7.3）。チャットの get_health_profile も使う
import type postgres from 'postgres';
import type { RecordRow } from './write.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type HealthSummary = {
  current: RecordRow[]; // いまの病気（治療中・経過観察）
  allergies: RecordRow[];
  medications: RecordRow[]; // 服薬中
  past: RecordRow[]; // 既往歴（いまの病気以外）
  vaccinations: RecordRow[];
  visits: RecordRow[]; // 最近の受診（5件）
};

const rows = async (q: Promise<{ row: RecordRow }[]>) => (await q).map((r) => r.row);

// 飲みはじめが無いか today 以前で、飲み終わりが無いか today 以降
export function currentMedications(sql: Sql, childId: number, today: string) {
  return rows(sql<{ row: RecordRow }[]>`
    select to_jsonb(t) as row from health.medications t
    where child_id = ${childId} and deleted_at is null
      and (start_date is null or start_date <= ${today}::date)
      and (end_date is null or end_date >= ${today}::date)
    order by start_date desc nulls last, id desc
  `);
}

export async function healthSummary(sql: Sql, childId: number, today: string): Promise<HealthSummary> {
  const conditions = await rows(sql<{ row: RecordRow }[]>`
    select to_jsonb(t) as row from health.conditions t
    where child_id = ${childId} and deleted_at is null
    order by onset_date desc nulls last, id desc
  `);
  const isCurrent = (r: RecordRow) => r.status === 'treating' || r.status === 'observing';
  return {
    current: conditions.filter(isCurrent),
    allergies: await rows(sql<{ row: RecordRow }[]>`
      select to_jsonb(t) as row from health.allergies t
      where child_id = ${childId} and deleted_at is null order by confirmed_date desc nulls last, id desc
    `),
    medications: await currentMedications(sql, childId, today),
    past: conditions.filter((r) => !isCurrent(r)),
    vaccinations: await rows(sql<{ row: RecordRow }[]>`
      select to_jsonb(t) as row from health.vaccinations t
      where child_id = ${childId} and deleted_at is null order by vaccinated_on, id
    `),
    visits: await rows(sql<{ row: RecordRow }[]>`
      select to_jsonb(t) as row from health.visits t
      where child_id = ${childId} and deleted_at is null order by visit_date desc, id desc limit 5
    `),
  };
}
