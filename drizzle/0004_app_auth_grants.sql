-- 認証のテーブルの権限（docs/design.md 3.4）。app スキーマの既定は portal に SELECT / INSERT / UPDATE
-- portal が乗っ取られても、ユーザーと招待は作れないようにする（作るのは CLI = app_owner だけ）
REVOKE INSERT, UPDATE ON app.users FROM portal;
--> statement-breakpoint
REVOKE INSERT, UPDATE ON app.invites FROM portal;
--> statement-breakpoint
GRANT UPDATE (used_at) ON app.invites TO portal;
--> statement-breakpoint
GRANT DELETE ON app.invites TO portal;
--> statement-breakpoint
REVOKE UPDATE ON app.passkeys FROM portal;
--> statement-breakpoint
GRANT UPDATE (counter, last_used_at, device_label, revoked_at) ON app.passkeys TO portal;
--> statement-breakpoint
-- ログアウトと期限切れの掃除のため、物理 DELETE を許す
GRANT DELETE ON app.sessions, app.auth_challenges TO portal;
