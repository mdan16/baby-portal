import { bigint, boolean, customType, index, pgSchema, smallint, smallserial, text, timestamp } from 'drizzle-orm/pg-core';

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
