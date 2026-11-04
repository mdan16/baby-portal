-- ロールはクラスタ全体で共有される。既にあればスキップ（並行実行でも衝突しない）
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['poller', 'portal', 'backup'] LOOP
    BEGIN
      EXECUTE format('CREATE ROLE %I LOGIN', r);
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END;
  END LOOP;
END
$$;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS "health";
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS "app";
--> statement-breakpoint

-- piyolog：poller は書き込み（children は読み取りのみ）、portal は読み取りのみ
GRANT USAGE ON SCHEMA piyolog TO poller, portal;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA piyolog TO poller;
--> statement-breakpoint
REVOKE INSERT, UPDATE ON piyolog.children FROM poller;
--> statement-breakpoint
GRANT USAGE ON ALL SEQUENCES IN SCHEMA piyolog TO poller;
--> statement-breakpoint
GRANT SELECT ON ALL TABLES IN SCHEMA piyolog TO portal;
--> statement-breakpoint
GRANT UPDATE (display_name, birth_date) ON piyolog.children TO portal;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA piyolog GRANT SELECT, INSERT, UPDATE ON TABLES TO poller;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA piyolog GRANT USAGE ON SEQUENCES TO poller;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA piyolog GRANT SELECT ON TABLES TO portal;
--> statement-breakpoint

-- health / app：portal が読み書き（物理 DELETE は付与しない）
GRANT USAGE ON SCHEMA health, app TO portal;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA health GRANT SELECT, INSERT, UPDATE ON TABLES TO portal;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA health GRANT USAGE ON SEQUENCES TO portal;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT, UPDATE ON TABLES TO portal;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT USAGE ON SEQUENCES TO portal;
--> statement-breakpoint

-- backup：全体の読み取り（pg_dump 用）
GRANT pg_read_all_data TO backup;
