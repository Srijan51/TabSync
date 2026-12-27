CREATE TABLE "api_rate_limit_buckets" (
	"bucket_hash" char(64) PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"hit_count" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "api_rate_limit_buckets_hit_count_positive" CHECK ("api_rate_limit_buckets"."hit_count" > 0)
);
--> statement-breakpoint
CREATE INDEX "api_rate_limit_buckets_expires_at_idx" ON "api_rate_limit_buckets" USING btree ("expires_at");