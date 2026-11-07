import { sql } from 'drizzle-orm';
import {
  bigserial,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  smallserial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const piyolog = pgSchema('piyolog');

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const children = piyolog.table('children', {
  id: smallserial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  displayName: text('display_name').notNull(),
  birthDate: date('birth_date'),
});

export const feedState = piyolog.table('feed_state', {
  childId: smallint('child_id')
    .primaryKey()
    .references(() => children.id),
  period: text('period').notNull().default('24h'),
  urlIssuedAt: date('url_issued_at'),
  urlExpiresDays: integer('url_expires_days').notNull().default(90),
  lastAttemptAt: tstz('last_attempt_at'),
  lastSuccessAt: tstz('last_success_at'),
  lastErrorCode: text('last_error_code'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  nextAllowedAt: tstz('next_allowed_at'),
});

// フィードURLやレスポンス本文は保存しない
export const feedFetches = piyolog.table(
  'feed_fetches',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    childId: smallint('child_id')
      .notNull()
      .references(() => children.id),
    startedAt: tstz('started_at').notNull(),
    finishedAt: tstz('finished_at').notNull(),
    httpStatus: integer('http_status'),
    errorCode: text('error_code'),
    schemaVersion: integer('schema_version'),
    generatedAt: tstz('generated_at'),
    rangeFrom: tstz('range_from'),
    rangeTo: tstz('range_to'),
    nRecords: integer('n_records'),
    nInserted: integer('n_inserted'),
    nChanged: integer('n_changed'),
    nDeleted: integer('n_deleted'),
    nRestored: integer('n_restored'),
  },
  (t) => [index('feed_fetches_child_started_idx').on(t.childId, t.startedAt)],
);

// 正規化列は省略されたら NULL のまま（0 を補わない）
export const events = piyolog.table(
  'events',
  {
    childId: smallint('child_id')
      .notNull()
      .references(() => children.id),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    occurredAt: tstz('occurred_at').notNull(),
    valueNum: numeric('value_num', { mode: 'number' }),
    valueUnit: text('value_unit'),
    leftSec: integer('left_sec'),
    rightSec: integer('right_sec'),
    lastSide: text('last_side'),
    footLeftCm: numeric('foot_left_cm', { mode: 'number' }),
    footRightCm: numeric('foot_right_cm', { mode: 'number' }),
    poopAmount: text('poop_amount'),
    poopHardness: text('poop_hardness'),
    poopColor: text('poop_color'),
    memo: text('memo'),
    raw: jsonb('raw').notNull(),
    firstSeenAt: tstz('first_seen_at').notNull(),
    lastSeenAt: tstz('last_seen_at').notNull(),
    contentChangedAt: tstz('content_changed_at'),
    deletedAt: tstz('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.childId, t.eventId] }),
    index('events_child_occurred_idx').on(t.childId, t.occurredAt).where(sql`${t.deletedAt} is null`),
    index('events_child_type_occurred_idx')
      .on(t.childId, t.type, t.occurredAt)
      .where(sql`${t.deletedAt} is null`),
  ],
);
