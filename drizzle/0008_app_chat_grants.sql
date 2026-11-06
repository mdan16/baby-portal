-- 会話とメッセージ・利用量は追記だけ（docs/design.md 6.0.1）。app の既定は portal に SELECT / INSERT / UPDATE
REVOKE UPDATE ON app.messages, app.api_usage, app.conversations FROM portal;
--> statement-breakpoint
GRANT UPDATE (title, model_tier, updated_at) ON app.conversations TO portal;
--> statement-breakpoint
-- メモには個人情報が入りうるので、設定画面で ON にするまで Claude に渡さない
INSERT INTO app.settings (key, value) VALUES ('share_memo_with_ai', 'false') ON CONFLICT (key) DO NOTHING;
