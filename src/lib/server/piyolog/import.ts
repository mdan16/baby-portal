import type postgres from 'postgres';
import type { TextExport } from './text-export.ts';
import { uniqueEvents, upsertEvents } from './sync.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type ImportCounts = {
  records: number;
  inserted: number;
  changed: number;
  deleted: number;
  restored: number;
  skipped: number; // フィードの範囲に入るので入れなかった数
  diaryLines: number;
  cutoff: Date | null;
  byType: Record<string, number>;
};

// 1トランザクション内で呼ぶこと（docs/design.md 4.2.3）
export async function importTextExport(sql: Sql, childId: number, text: TextExport, now: Date): Promise<ImportCounts> {
  const [first] = await sql<{ cutoff: Date | null }[]>`
    select min(range_from) as cutoff from piyolog.feed_fetches where child_id = ${childId} and error_code is null
  `;
  const cutoff = first?.cutoff ?? null;
  const before = uniqueEvents(text.events).filter((e) => cutoff === null || e.occurredAt < cutoff);
  const counts = await upsertEvents(sql, childId, before, now);

  // 入力に含まれる日のうち範囲より前で、今回の入力に無いテキスト由来の行
  const deleted = await sql`
    update piyolog.events set deleted_at = ${now}
    where child_id = ${childId}
      and event_id like 'text:%'
      and (occurred_at at time zone 'Asia/Tokyo')::date = any(${text.days}::date[])
      and (${cutoff}::timestamptz is null or occurred_at < ${cutoff})
      and deleted_at is null
      and event_id <> all(${before.map((e) => e.eventId)}::text[])
  `;

  const byType: Record<string, number> = {};
  for (const e of before) byType[e.type] = (byType[e.type] ?? 0) + 1;
  return {
    records: before.length,
    ...counts,
    deleted: deleted.count,
    skipped: text.events.length - before.length,
    diaryLines: text.diaryLines,
    cutoff,
    byType,
  };
}
