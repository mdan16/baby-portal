CREATE SCHEMA "piyolog";
--> statement-breakpoint
CREATE TABLE "piyolog"."children" (
	"id" "smallserial" PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"birth_date" date,
	CONSTRAINT "children_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "piyolog"."events" (
	"child_id" smallint NOT NULL,
	"event_id" text NOT NULL,
	"type" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"value_num" numeric,
	"value_unit" text,
	"left_sec" integer,
	"right_sec" integer,
	"last_side" text,
	"foot_left_cm" numeric,
	"foot_right_cm" numeric,
	"poop_amount" text,
	"poop_hardness" text,
	"poop_color" text,
	"memo" text,
	"raw" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"content_changed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "events_child_id_event_id_pk" PRIMARY KEY("child_id","event_id")
);
--> statement-breakpoint
CREATE TABLE "piyolog"."feed_fetches" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"http_status" integer,
	"error_code" text,
	"schema_version" integer,
	"generated_at" timestamp with time zone,
	"range_from" timestamp with time zone,
	"range_to" timestamp with time zone,
	"n_records" integer,
	"n_inserted" integer,
	"n_changed" integer,
	"n_deleted" integer,
	"n_restored" integer
);
--> statement-breakpoint
CREATE TABLE "piyolog"."feed_state" (
	"child_id" smallint PRIMARY KEY NOT NULL,
	"period" text DEFAULT '24h' NOT NULL,
	"url_issued_at" date,
	"url_expires_days" integer DEFAULT 90 NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error_code" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"next_allowed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "piyolog"."events" ADD CONSTRAINT "events_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "piyolog"."feed_fetches" ADD CONSTRAINT "feed_fetches_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "piyolog"."feed_state" ADD CONSTRAINT "feed_state_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_child_occurred_idx" ON "piyolog"."events" USING btree ("child_id","occurred_at") WHERE "piyolog"."events"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "events_child_type_occurred_idx" ON "piyolog"."events" USING btree ("child_id","type","occurred_at") WHERE "piyolog"."events"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "feed_fetches_child_started_idx" ON "piyolog"."feed_fetches" USING btree ("child_id","started_at");