import type postgres from 'postgres';
import type { FeedEvent } from './schema.ts';
import type { TextExport } from './text-export.ts';
import { uniqueEvents, upsertEvents } from './sync.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type ImportCounts = {
  records: number;
  inserted: number;
  changed: number;
  deleted: number;
  restored: number;
  filled: number; // フィードの取得が始まった後で、フィードに無かったので入れた数
  inFeed: number; // フィードにあったので入れなかった数
  afterFeedRange: number; // 今のフィードの範囲なので入れなかった数
  diaryLines: number;
  feedFrom: Date | null;
  feedTo: Date | null;
  byType: Record<string, number>;
};

const minuteKey = (type: string, at: Date) => `${type}@${Math.floor(at.getTime() / 60_000)}`;

// event_id の末尾は、同じ分・同じ type の中での順番（text-export.ts）
const seqOf = (e: FeedEvent) => Number(e.eventId.slice(e.eventId.lastIndexOf(':') + 1));

// 1トランザクション内で呼ぶこと（docs/design.md 4.2.3）
export async function importTextExport(sql: Sql, childId: number, text: TextExport, now: Date): Promise<ImportCounts> {
  const [range] = await sql<{ from: Date | null; to: Date | null }[]>`
    select min(range_from) as from, max(range_from) as to
    from piyolog.feed_fetches where child_id = ${childId} and error_code is null
  `;
  const feedFrom = range?.from ?? null;
  const feedTo = range?.to ?? null;

  // 補う範囲にあるフィードの行の数（type・分ごと）
  const inFeedCount = new Map<string, number>();
  if (feedFrom && feedTo) {
    const rows = await sql<{ type: string; at: Date; n: number }[]>`
      select type, date_trunc('minute', occurred_at) as at, count(*)::int as n from piyolog.events
      where child_id = ${childId} and event_id not like 'text:%' and deleted_at is null
        and occurred_at >= ${feedFrom} and occurred_at < ${feedTo}
      group by 1, 2
    `;
    for (const r of rows) inFeedCount.set(minuteKey(r.type, r.at), r.n);
  }

  let inFeed = 0;
  let afterFeedRange = 0;
  let filled = 0;
  const picked: FeedEvent[] = [];
  for (const e of uniqueEvents(text.events)) {
    if (!feedFrom || !feedTo || e.occurredAt < feedFrom) {
      picked.push(e);
    } else if (e.occurredAt >= feedTo) {
      afterFeedRange++;
    } else if (seqOf(e) <= (inFeedCount.get(minuteKey(e.type, e.occurredAt)) ?? 0)) {
      inFeed++;
    } else {
      picked.push(e);
      filled++;
    }
  }
  const counts = await upsertEvents(sql, childId, picked, now);

  // 入力に含まれる日のうち今のフィードの範囲より前で、今回入れる記録に無いテキスト由来の行
  const deleted = await sql`
    update piyolog.events set deleted_at = ${now}
    where child_id = ${childId}
      and event_id like 'text:%'
      and (occurred_at at time zone 'Asia/Tokyo')::date = any(${text.days}::date[])
      and (${feedTo}::timestamptz is null or occurred_at < ${feedTo})
      and deleted_at is null
      and event_id <> all(${picked.map((e) => e.eventId)}::text[])
  `;

  const byType: Record<string, number> = {};
  for (const e of picked) byType[e.type] = (byType[e.type] ?? 0) + 1;
  return {
    records: picked.length,
    ...counts,
    deleted: deleted.count,
    filled,
    inFeed,
    afterFeedRange,
    diaryLines: text.diaryLines,
    feedFrom,
    feedTo,
    byType,
  };
}
