CREATE TABLE "app"."system_status" (
	"key" text PRIMARY KEY NOT NULL,
	"ok" boolean NOT NULL,
	"message" text,
	"at" timestamp with time zone NOT NULL
);
