CREATE TABLE "app"."pending_records" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" bigint NOT NULL,
	"tool_use_id" text NOT NULL,
	"kind" text NOT NULL,
	"action" text NOT NULL,
	"child_id" smallint NOT NULL,
	"record_id" bigint,
	"expected_version" integer,
	"payload" jsonb NOT NULL,
	"reason" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"edited" boolean DEFAULT false NOT NULL,
	"resolved_by" smallint,
	"resolved_at" timestamp with time zone,
	"resolved_record_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_records_tool_use_id_unique" UNIQUE("tool_use_id"),
	CONSTRAINT "pending_records_action_check" CHECK ("app"."pending_records"."action" in ('create', 'update')),
	CONSTRAINT "pending_records_status_check" CHECK ("app"."pending_records"."status" in ('pending', 'confirmed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "app"."pending_records" ADD CONSTRAINT "pending_records_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "app"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."pending_records" ADD CONSTRAINT "pending_records_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "piyolog"."children"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."pending_records" ADD CONSTRAINT "pending_records_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "app"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_records_status_idx" ON "app"."pending_records" USING btree ("status","created_at");