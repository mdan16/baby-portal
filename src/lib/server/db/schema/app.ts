import { sql } from 'drizzle-orm';
import {
  check,
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  smallint,
  smallserial,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { children } from './piyolog.ts';

export const app = pgSchema('app');

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' });

// ユーザーは CLI だけが作る。画面に出すのは display_name
export const users = app.table('users', {
  id: smallserial('id').primaryKey(),
  name: text('name').notNull().unique(),
  displayName: text('display_name').notNull(),
  createdAt: tstz('created_at').notNull().defaultNow(),
  disabledAt: tstz('disabled_at'),
});

export const passkeys = app.table(
  'passkeys',
  {
    id: text('id').primaryKey(), // credential ID（base64url）
    userId: smallint('user_id')
      .notNull()
      .references(() => users.id),
    publicKey: bytea('public_key').notNull(),
    counter: bigint('counter', { mode: 'number' }).notNull().default(0),
    transports: text('transports').array().notNull().default([]),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    deviceLabel: text('device_label'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    lastUsedAt: tstz('last_used_at'),
    revokedAt: tstz('revoked_at'),
  },
  (t) => [index('passkeys_user_idx').on(t.userId)],
);

// id は Cookie の値の SHA-256。値そのものは保存しない
export const sessions = app.table(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: smallint('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: tstz('created_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_expires_idx').on(t.expiresAt)],
);

export const invites = app.table('invites', {
  tokenHash: text('token_hash').primaryKey(),
  userId: smallint('user_id')
    .notNull()
    .references(() => users.id),
  createdAt: tstz('created_at').notNull().defaultNow(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
});

// WebAuthn のチャレンジ。オプションを返してから検証するまでの間だけ持つ
export const authChallenges = app.table('auth_challenges', {
  id: text('id').primaryKey(),
  purpose: text('purpose').notNull(),
  challenge: text('challenge').notNull(),
  inviteTokenHash: text('invite_token_hash').references(() => invites.tokenHash, { onDelete: 'cascade' }),
  createdAt: tstz('created_at').notNull().defaultNow(),
  expiresAt: tstz('expires_at').notNull(),
});

// 定期処理の結果（docs/design.md 8.1）。いまは backup だけ
export const systemStatus = app.table('system_status', {
  key: text('key').primaryKey(),
  ok: boolean('ok').notNull(),
  message: text('message'),
  at: tstz('at').notNull(),
});

// チャット（docs/design.md 6.0.1）。会話は各自のもの
export const conversations = app.table(
  'conversations',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: smallint('user_id')
      .notNull()
      .references(() => users.id),
    title: text('title').notNull(),
    modelTier: text('model_tier').notNull().default('daily'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [index('conversations_user_updated_idx').on(t.userId, t.updatedAt.desc())],
);

// content は Anthropic の content ブロックの配列そのもの。追記だけで、書き換えない
export const messages = app.table(
  'messages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    conversationId: bigint('conversation_id', { mode: 'number' })
      .notNull()
      .references(() => conversations.id),
    seq: integer('seq').notNull(),
    role: text('role').notNull(),
    content: jsonb('content').notNull(),
    model: text('model'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [unique('messages_conversation_seq_key').on(t.conversationId, t.seq)],
);

export const apiUsage = app.table(
  'api_usage',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: tstz('at').notNull().defaultNow(),
    userId: smallint('user_id')
      .notNull()
      .references(() => users.id),
    conversationId: bigint('conversation_id', { mode: 'number' }).references(() => conversations.id),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6, mode: 'number' }).notNull(),
  },
  (t) => [index('api_usage_at_idx').on(t.at)],
);

export const settings = app.table('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: smallint('updated_by').references(() => users.id),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

// チャットが提案した、確認待ちの健康記録（docs/design.md 6.7.5）。夫婦のどちらでも確定できる
export const pendingRecords = app.table(
  'pending_records',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    conversationId: bigint('conversation_id', { mode: 'number' })
      .notNull()
      .references(() => conversations.id),
    toolUseId: text('tool_use_id').notNull().unique(),
    kind: text('kind').notNull(),
    action: text('action').notNull(),
    childId: smallint('child_id')
      .notNull()
      .references(() => children.id),
    recordId: bigint('record_id', { mode: 'number' }),
    expectedVersion: integer('expected_version'),
    payload: jsonb('payload').notNull(),
    reason: text('reason'),
    status: text('status').notNull().default('pending'),
    edited: boolean('edited').notNull().default(false),
    resolvedBy: smallint('resolved_by').references(() => users.id),
    resolvedAt: tstz('resolved_at'),
    resolvedRecordId: bigint('resolved_record_id', { mode: 'number' }),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('pending_records_action_check', sql`${t.action} in ('create', 'update')`),
    check('pending_records_status_check', sql`${t.status} in ('pending', 'confirmed', 'cancelled')`),
    index('pending_records_status_idx').on(t.status, t.createdAt),
  ],
);
