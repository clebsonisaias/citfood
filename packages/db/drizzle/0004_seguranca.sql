ALTER TABLE "addresses" ADD COLUMN "location_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "location_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_phone_idx" ON "orders" USING btree ("customer_phone");