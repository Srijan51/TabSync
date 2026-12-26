ALTER TYPE "public"."order_status" ADD VALUE 'needs_owner_approval' BEFORE 'confirmed';--> statement-breakpoint
CREATE TABLE "credit_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"order_id" uuid,
	"action" varchar(32) NOT NULL,
	"risk_level_at_time" varchar(32) NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_promises" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "payment_promises" ALTER COLUMN "status" SET DEFAULT 'open'::text;--> statement-breakpoint
DROP TYPE "public"."promise_status";--> statement-breakpoint
CREATE TYPE "public"."promise_status" AS ENUM('open', 'kept', 'partly_kept', 'broken', 'rescheduled', 'pending', 'fulfilled', 'cancelled');--> statement-breakpoint
ALTER TABLE "payment_promises" ALTER COLUMN "status" SET DEFAULT 'open'::"public"."promise_status";--> statement-breakpoint
ALTER TABLE "payment_promises" ALTER COLUMN "status" SET DATA TYPE "public"."promise_status" USING "status"::"public"."promise_status";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "credit_limit_paise" integer;--> statement-breakpoint
ALTER TABLE "payment_promises" ADD COLUMN "paid_amount_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_promises" ADD COLUMN "reschedule_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_promises" ADD COLUMN "rescheduled_from_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_promises" ADD COLUMN "judged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credit_overrides" ADD CONSTRAINT "credit_overrides_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_overrides" ADD CONSTRAINT "credit_overrides_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_overrides" ADD CONSTRAINT "credit_overrides_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_overrides_customer_created_idx" ON "credit_overrides" USING btree ("customer_id","created_at" desc);