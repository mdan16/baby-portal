-- バックアップの結果は backup だけが書き、portal は読むだけ（docs/design.md 8.1）
REVOKE INSERT, UPDATE ON app.system_status FROM portal;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO backup;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON app.system_status TO backup;
