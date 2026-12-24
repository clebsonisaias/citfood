ALTER TABLE "stores" ADD COLUMN "hours" jsonb;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "manual_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "neighborhood_fees" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "late_limits" jsonb;