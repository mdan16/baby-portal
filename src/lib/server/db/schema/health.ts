import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  smallint,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { users } from './app.ts';
import { children } from './piyolog.ts';

export const health = pgSchema('health');

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// 全テーブルの共通列（docs/design.md 3.3・6.7.1）。recorded_by は最初に記録した人
const common = () => ({
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  childId: smallint('child_id')
    .notNull()
    .references(() => children.id),
  recordedBy: smallint('recorded_by')
    .notNull()
    .references(() => users.id),
  source: text('source').notNull(),
  version: integer('version').notNull().default(1),
  createdAt: tstz('created_at').notNull().defaultNow(),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
  deletedAt: tstz('deleted_at'),
});

const sourceCheck = (name: string, t: { source: unknown }) =>
  check(`${name}_source_check`, sql`${t.source} in ('chat', 'manual', 'piyolog')`);
const certaintyCheck = (name: string, c: unknown) =>
  check(`${name}_certainty_check`, sql`${c} in ('diagnosed', 'suspected')`);

export const conditions = health.table(
  'conditions',
  {
    ...common(),
    name: text('name').notNull(),
    onsetDate: date('onset_date'),
    status: text('status'),
    certainty: text('certainty'),
    resolvedDate: date('resolved_date'),
    notes: text('notes'),
  },
  (t) => [
    sourceCheck('conditions', t),
    certaintyCheck('conditions', t.certainty),
    check('conditions_status_check', sql`${t.status} in ('treating', 'observing', 'resolved')`),
    index('conditions_child_idx').on(t.childId, t.onsetDate),
  ],
);

export const visits = health.table(
  'visits',
  {
    ...common(),
    visitDate: date('visit_date').notNull(),
    facility: text('facility'),
    reason: text('reason'),
    diagnosis: text('diagnosis'),
    instructions: text('instructions'),
    conditionId: bigint('condition_id', { mode: 'number' }).references(() => conditions.id),
    relatedEventIds: text('related_event_ids').array(),
  },
  (t) => [sourceCheck('visits', t), index('visits_child_idx').on(t.childId, t.visitDate)],
);

export const medications = health.table(
  'medications',
  {
    ...common(),
    name: text('name').notNull(),
    startDate: date('start_date'),
    endDate: date('end_date'),
    dosageNote: text('dosage_note'),
    visitId: bigint('visit_id', { mode: 'number' }).references(() => visits.id),
  },
  (t) => [sourceCheck('medications', t), index('medications_child_idx').on(t.childId, t.startDate)],
);

export const allergies = health.table(
  'allergies',
  {
    ...common(),
    target: text('target').notNull(),
    reaction: text('reaction'),
    certainty: text('certainty'),
    confirmedDate: date('confirmed_date'),
  },
  (t) => [
    sourceCheck('allergies', t),
    certaintyCheck('allergies', t.certainty),
    index('allergies_child_idx').on(t.childId, t.confirmedDate),
  ],
);

export const vaccinations = health.table(
  'vaccinations',
  {
    ...common(),
    vaccinatedOn: date('vaccinated_on').notNull(),
    vaccineName: text('vaccine_name').notNull(),
    doseNumber: integer('dose_number'),
    reactionNote: text('reaction_note'),
    relatedEventId: text('related_event_id'),
  },
  (t) => [sourceCheck('vaccinations', t), index('vaccinations_child_idx').on(t.childId, t.vaccinatedOn)],
);

export const notes = health.table(
  'notes',
  {
    ...common(),
    body: text('body').notNull(),
    tags: text('tags').array(),
    noteDate: date('note_date'),
  },
  (t) => [sourceCheck('notes', t), index('notes_child_idx').on(t.childId, t.noteDate)],
);

// 版ごとの行全体を残す（追記だけ。portal に UPDATE を付けない）
export const recordRevisions = health.table(
  'record_revisions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    recordType: text('record_type').notNull(),
    recordId: bigint('record_id', { mode: 'number' }).notNull(),
    version: integer('version').notNull(),
    data: jsonb('data').notNull(),
    op: text('op').notNull(),
    changedBy: smallint('changed_by')
      .notNull()
      .references(() => users.id),
    changedAt: tstz('changed_at').notNull().defaultNow(),
    reason: text('reason'),
    pendingId: bigint('pending_id', { mode: 'number' }),
  },
  (t) => [
    unique('record_revisions_version_key').on(t.recordType, t.recordId, t.version),
    check('record_revisions_op_check', sql`${t.op} in ('create', 'update', 'delete')`),
  ],
);
