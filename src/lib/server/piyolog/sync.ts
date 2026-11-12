import type postgres from 'postgres';
import type { Logger } from '../log.ts';
import { fetchFeed, type FeedErrorCode } from './client.ts';
import { parseFeed, type Feed, type FeedEvent } from './schema.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

export type SyncCounts = { records: number; inserted: number; changed: number; deleted: number; restored: number };

export type UpsertCounts = { inserted: number; changed: number; restored: number };

// 同じ event_id が2回出てきたら後のものを使う
export function uniqueEvents(events: FeedEvent[]): FeedEvent[] {
  return [...new Map(events.map((e) => [e.eventId, e])).values()];
}

// 1トランザクション内で呼ぶこと（docs/design.md 4.2 / 4.2.1）
export async function syncFeed(sql: Sql, childId: number, feed: Feed, now: Date): Promise<SyncCounts> {
  const unique = uniqueEvents(feed.events);
  const counts = await upsertEvents(sql, childId, unique, now);

  const deleted = await sql`
    update piyolog.events set deleted_at = ${now}
    where child_id = ${childId}
      and occurred_at >= ${feed.rangeFrom} and occurred_at < ${feed.rangeTo}
      and deleted_at is null
      and event_id <> all(${unique.map((e) => e.eventId)}::text[])
  `;

  return { records: unique.length, ...counts, deleted: deleted.count };
}

// event_id が重複していないこと（uniqueEvents を通す）
export async function upsertEvents(sql: Sql, childId: number, unique: FeedEvent[], now: Date): Promise<UpsertCounts> {
  const rows = unique.map((e: FeedEvent) => ({
    event_id: e.eventId,
    type: e.type,
    occurred_at: e.occurredAt.toISOString(),
    value_num: e.valueNum,
    value_unit: e.valueUnit,
    left_sec: e.leftSec,
    right_sec: e.rightSec,
    last_side: e.lastSide,
    foot_left_cm: e.footLeftCm,
    foot_right_cm: e.footRightCm,
    poop_amount: e.poopAmount,
    poop_hardness: e.poopHardness,
    poop_color: e.poopColor,
    memo: e.memo,
    raw: e.raw,
  }));

  const upserted = await sql<{ inserted: boolean; changed: boolean; restored: boolean }[]>`
    insert into piyolog.events as ev (
      child_id, event_id, type, occurred_at, value_num, value_unit, left_sec, right_sec, last_side,
      foot_left_cm, foot_right_cm, poop_amount, poop_hardness, poop_color, memo, raw,
      first_seen_at, last_seen_at
    )
    select ${childId}, r.event_id, r.type, r.occurred_at, r.value_num, r.value_unit, r.left_sec, r.right_sec, r.last_side,
           r.foot_left_cm, r.foot_right_cm, r.poop_amount, r.poop_hardness, r.poop_color, r.memo, r.raw,
           ${now}, ${now}
    from jsonb_to_recordset(${sql.json(rows as postgres.JSONValue)}) as r(
      event_id text, type text, occurred_at timestamptz, value_num numeric, value_unit text,
      left_sec int, right_sec int, last_side text, foot_left_cm numeric, foot_right_cm numeric,
      poop_amount text, poop_hardness text, poop_color text, memo text, raw jsonb
    )
    on conflict (child_id, event_id) do update set
      type = excluded.type, occurred_at = excluded.occurred_at,
      value_num = excluded.value_num, value_unit = excluded.value_unit,
      left_sec = excluded.left_sec, right_sec = excluded.right_sec, last_side = excluded.last_side,
      foot_left_cm = excluded.foot_left_cm, foot_right_cm = excluded.foot_right_cm,
      poop_amount = excluded.poop_amount, poop_hardness = excluded.poop_hardness, poop_color = excluded.poop_color,
      memo = excluded.memo, raw = excluded.raw,
      last_seen_at = excluded.last_seen_at,
      content_changed_at = case when ev.raw is distinct from excluded.raw then excluded.last_seen_at else ev.content_changed_at end,
      deleted_at = null
    returning
      old.event_id is null as inserted,
      old.event_id is not null and old.raw is distinct from new.raw as changed,
      old.deleted_at is not null as restored
  `;

  return {
    inserted: upserted.filter((r) => r.inserted).length,
    changed: upserted.filter((r) => r.changed).length,
    restored: upserted.filter((r) => r.restored).length,
  };
}

// min(2^(n-1), 60) 分 + 0〜30 秒のジッタ
export function backoffMs(consecutiveFailures: number, random: () => number): number {
  const minutes = Math.min(2 ** Math.max(consecutiveFailures - 1, 0), 60);
  return minutes * 60_000 + Math.floor(random() * 30_000);
}

export type PollErrorCode = FeedErrorCode | 'schema_mismatch' | 'parse_error' | 'missing_url';

export type PollOutcome =
  | { kind: 'skipped' }
  | { kind: 'synced'; counts: SyncCounts }
  | { kind: 'stale' }
  | { kind: 'failed'; code: PollErrorCode; status?: number };

export type PollDeps = {
  sql: postgres.Sql;
  logger: Logger;
  feedUrl: (slug: string) => string | undefined;
  now?: () => Date;
  random?: () => number;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export type Child = { id: number; slug: string };

type FeedStateRow = { next_allowed_at: Date | null; consecutive_failures: number };

export async function pollChild(deps: PollDeps, child: Child): Promise<PollOutcome> {
  const now = deps.now ?? (() => new Date());
  const random = deps.random ?? Math.random;
  const log = deps.logger.child({ child: child.slug });
  const startedAt = now();

  await deps.sql`insert into piyolog.feed_state (child_id) values (${child.id}) on conflict do nothing`;
  const [state] = await deps.sql<FeedStateRow[]>`
    select next_allowed_at, consecutive_failures from piyolog.feed_state where child_id = ${child.id}
  `;
  if (state!.next_allowed_at && state!.next_allowed_at > startedAt) {
    log.debug('skipped (backoff)');
    return { kind: 'skipped' };
  }

  const url = deps.feedUrl(child.slug);
  let failure: Extract<PollOutcome, { kind: 'failed' }> | undefined;
  let feed: Feed | undefined;
  if (!url) {
    failure = { kind: 'failed', code: 'missing_url' };
  } else {
    const res = await fetchFeed(url, { fetch: deps.fetch, timeoutMs: deps.timeoutMs });
    if (!res.ok) {
      failure = { kind: 'failed', code: res.error.code, status: res.error.status };
    } else {
      const parsed = parseFeed(res.body);
      if (parsed.ok) feed = parsed.feed;
      else failure = { kind: 'failed', code: parsed.code, status: 200 };
    }
  }

  // 同期と feed_state・feed_fetches の更新は同じトランザクションで行う
  const outcome = await deps.sql.begin(async (tx): Promise<PollOutcome> => {
    const finishedAt = now();
    if (feed) {
      const [prev] = await tx<{ generated_at: Date | null }[]>`
        select max(generated_at) as generated_at from piyolog.feed_fetches
        where child_id = ${child.id} and error_code is null
      `;
      if (prev?.generated_at && feed.generatedAt < prev.generated_at) {
        await insertFetch(tx, child.id, startedAt, finishedAt, { status: 200, code: 'stale_response', feed });
        await tx`update piyolog.feed_state set last_attempt_at = ${startedAt} where child_id = ${child.id}`;
        return { kind: 'stale' };
      }
      const counts = await syncFeed(tx, child.id, feed, startedAt);
      await insertFetch(tx, child.id, startedAt, finishedAt, { status: 200, feed, counts });
      await tx`
        update piyolog.feed_state set
          last_attempt_at = ${startedAt}, last_success_at = ${startedAt}, last_error_code = null,
          consecutive_failures = 0, next_allowed_at = null
        where child_id = ${child.id}
      `;
      return { kind: 'synced', counts };
    }
    const failed = failure!;
    const failures = state!.consecutive_failures + 1;
    const nextAllowedAt = new Date(startedAt.getTime() + backoffMs(failures, random));
    await insertFetch(tx, child.id, startedAt, finishedAt, { status: failed.status, code: failed.code });
    await tx`
      update piyolog.feed_state set
        last_attempt_at = ${startedAt}, last_error_code = ${failed.code},
        consecutive_failures = ${failures}, next_allowed_at = ${nextAllowedAt}
      where child_id = ${child.id}
    `;
    return failed;
  });

  if (outcome.kind === 'synced') {
    log.info({ ...outcome.counts, ms: now().getTime() - startedAt.getTime() }, 'synced');
  } else if (outcome.kind === 'stale') {
    log.warn('stale response ignored');
  } else if (outcome.kind === 'failed') {
    log.warn({ code: outcome.code, status: outcome.status }, 'fetch failed');
  }
  return outcome;
}

async function insertFetch(
  tx: Sql,
  childId: number,
  startedAt: Date,
  finishedAt: Date,
  r: { status?: number; code?: string; feed?: Feed; counts?: SyncCounts },
) {
  await tx`
    insert into piyolog.feed_fetches (
      child_id, started_at, finished_at, http_status, error_code, schema_version, generated_at, range_from, range_to,
      n_records, n_inserted, n_changed, n_deleted, n_restored
    ) values (
      ${childId}, ${startedAt}, ${finishedAt}, ${r.status ?? null}, ${r.code ?? null},
      ${r.feed ? 1 : null}, ${r.feed?.generatedAt ?? null}, ${r.feed?.rangeFrom ?? null}, ${r.feed?.rangeTo ?? null},
      ${r.counts?.records ?? null}, ${r.counts?.inserted ?? null}, ${r.counts?.changed ?? null},
      ${r.counts?.deleted ?? null}, ${r.counts?.restored ?? null}
    )
  `;
}
