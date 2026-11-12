-- health スキーマは 0001 で作成済み（権限の既定値もそこで設定している）
CREATE SCHEMA IF NOT EXISTS "health";
--> statement-breakpoint
CREATE TABLE "health"."allergies" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"target" text NOT NULL,
	"reaction" text,
	"certainty" text,
	"confirmed_date" date,
	CONSTRAINT "allergies_source_check" CHECK ("health"."allergies"."source" in ('chat', 'manual', 'piyolog')),
	CONSTRAINT "allergies_certainty_check" CHECK ("health"."allergies"."certainty" in ('diagnosed', 'suspected'))
);
--> statement-breakpoint
CREATE TABLE "health"."conditions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"onset_date" date,
	"status" text,
	"certainty" text,
	"resolved_date" date,
	"notes" text,
	CONSTRAINT "conditions_source_check" CHECK ("health"."conditions"."source" in ('chat', 'manual', 'piyolog')),
	CONSTRAINT "conditions_certainty_check" CHECK ("health"."conditions"."certainty" in ('diagnosed', 'suspected')),
	CONSTRAINT "conditions_status_check" CHECK ("health"."conditions"."status" in ('treating', 'observing', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "health"."medications" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"name" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"dosage_note" text,
	"visit_id" bigint,
	CONSTRAINT "medications_source_check" CHECK ("health"."medications"."source" in ('chat', 'manual', 'piyolog'))
);
--> statement-breakpoint
CREATE TABLE "health"."notes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"body" text NOT NULL,
	"tags" text[],
	"note_date" date,
	CONSTRAINT "notes_source_check" CHECK ("health"."notes"."source" in ('chat', 'manual', 'piyolog'))
);
--> statement-breakpoint
CREATE TABLE "health"."record_revisions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"record_type" text NOT NULL,
	"record_id" bigint NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"op" text NOT NULL,
	"changed_by" smallint NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text,
	"pending_id" bigint,
	CONSTRAINT "record_revisions_version_key" UNIQUE("record_type","record_id","version"),
	CONSTRAINT "record_revisions_op_check" CHECK ("health"."record_revisions"."op" in ('create', 'update', 'delete'))
);
--> statement-breakpoint
CREATE TABLE "health"."vaccinations" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"vaccinated_on" date NOT NULL,
	"vaccine_name" text NOT NULL,
	"dose_number" integer,
	"reaction_note" text,
	"related_event_id" text,
	CONSTRAINT "vaccinations_source_check" CHECK ("health"."vaccinations"."source" in ('chat', 'manual', 'piyolog'))
);
--> statement-breakpoint
CREATE TABLE "health"."visits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"child_id" smallint NOT NULL,
	"recorded_by" smallint NOT NULL,
	"source" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"visit_date" date NOT NULL,
	"facility" text,
	"reason" text,
	"diagnosis" text,
	"instructions" text,
	"condition_id" bigint,
	"related_event_ids" text[],
	CONSTRAINT "visits_source_check" CHECK ("health"."visits"."source" in ('chat', 'manual', 'piyolog'))
);
--> statement-breakpoint
ALTER TABLE "health"."allergies" ADD CONSTRAINT "allergies_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."allergies" ADD CONSTRAINT "allergies_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."conditions" ADD CONSTRAINT "conditions_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."conditions" ADD CONSTRAINT "conditions_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."medications" ADD CONSTRAINT "medications_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."medications" ADD CONSTRAINT "medications_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."medications" ADD CONSTRAINT "medications_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "health"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."notes" ADD CONSTRAINT "notes_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."notes" ADD CONSTRAINT "notes_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."record_revisions" ADD CONSTRAINT "record_revisions_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."vaccinations" ADD CONSTRAINT "vaccinations_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."vaccinations" ADD CONSTRAINT "vaccinations_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."visits" ADD CONSTRAINT "visits_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."visits" ADD CONSTRAINT "visits_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health"."visits" ADD CONSTRAINT "visits_condition_id_conditions_id_fk" FOREIGN KEY ("condition_id") REFERENCES "health"."conditions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "allergies_child_idx" ON "health"."allergies" USING btree ("child_id","confirmed_date");--> statement-breakpoint
CREATE INDEX "conditions_child_idx" ON "health"."conditions" USING btree ("child_id","onset_date");--> statement-breakpoint
CREATE INDEX "medications_child_idx" ON "health"."medications" USING btree ("child_id","start_date");--> statement-breakpoint
CREATE INDEX "notes_child_idx" ON "health"."notes" USING btree ("child_id","note_date");--> statement-breakpoint
CREATE INDEX "vaccinations_child_idx" ON "health"."vaccinations" USING btree ("child_id","vaccinated_on");--> statement-breakpoint
CREATE INDEX "visits_child_idx" ON "health"."visits" USING btree ("child_id","visit_date");