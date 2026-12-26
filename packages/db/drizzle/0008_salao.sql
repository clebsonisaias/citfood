CREATE TYPE "public"."call_kind" AS ENUM('waiter', 'bill');--> statement-breakpoint
CREATE TYPE "public"."dining_method" AS ENUM('cash', 'pix', 'card');--> statement-breakpoint
CREATE TYPE "public"."round_status" AS ENUM('sent', 'ready', 'served');--> statement-breakpoint
CREATE TYPE "public"."spot_kind" AS ENUM('table', 'card');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('waiter', 'cashier');--> statement-breakpoint
CREATE TYPE "public"."tab_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TABLE "dining_buttons" (
	"store_id" uuid NOT NULL,
	"button_id" text NOT NULL,
	"spot_id" uuid,
	"battery" integer,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dining_buttons_store_id_button_id_pk" PRIMARY KEY("store_id","button_id")
);
--> statement-breakpoint
CREATE TABLE "dining_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"spot_id" uuid NOT NULL,
	"kind" "call_kind" NOT NULL,
	"source" text NOT NULL,
	"presses" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"answered_by_name" text
);
--> statement-breakpoint
CREATE TABLE "dining_settings" (
	"store_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"waiter_methods" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"service_bps" integer DEFAULT 0 NOT NULL,
	"button_key_hash" text,
	"buttons_seen_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dining_spots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"kind" "spot_kind" NOT NULL,
	"name" text NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dining_staff" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"role" "staff_role" NOT NULL,
	"invite_hash" text,
	"invite_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tab_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"round_id" uuid NOT NULL,
	"product_id" uuid,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"total" integer NOT NULL,
	"options" jsonb NOT NULL,
	"food_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by_name" text,
	"cancel_reason" text
);
--> statement-breakpoint
CREATE TABLE "tab_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tab_id" uuid NOT NULL,
	"method" "dining_method" NOT NULL,
	"amount" integer NOT NULL,
	"received" integer,
	"taken_by" uuid,
	"taken_by_name" text NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_name" text,
	"void_reason" text,
	CONSTRAINT "tab_payments_amount_ck" CHECK ("tab_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "tab_rounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"tab_id" uuid NOT NULL,
	"status" "round_status" DEFAULT 'sent' NOT NULL,
	"menu_day" date NOT NULL,
	"sent_by" uuid,
	"sent_by_name" text NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tabs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"spot_id" uuid,
	"spot_kind" "spot_kind" NOT NULL,
	"spot_name" text NOT NULL,
	"note" text,
	"status" "tab_status" DEFAULT 'open' NOT NULL,
	"service_bps" integer NOT NULL,
	"bill_requested_at" timestamp with time zone,
	"subtotal" integer DEFAULT 0 NOT NULL,
	"service" integer DEFAULT 0 NOT NULL,
	"opened_by" uuid,
	"opened_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_by" uuid,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dining_buttons" ADD CONSTRAINT "dining_buttons_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_buttons" ADD CONSTRAINT "dining_buttons_spot_id_dining_spots_id_fk" FOREIGN KEY ("spot_id") REFERENCES "public"."dining_spots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_calls" ADD CONSTRAINT "dining_calls_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_calls" ADD CONSTRAINT "dining_calls_spot_id_dining_spots_id_fk" FOREIGN KEY ("spot_id") REFERENCES "public"."dining_spots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_settings" ADD CONSTRAINT "dining_settings_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_spots" ADD CONSTRAINT "dining_spots_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_staff" ADD CONSTRAINT "dining_staff_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dining_staff" ADD CONSTRAINT "dining_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_items" ADD CONSTRAINT "tab_items_round_id_tab_rounds_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."tab_rounds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_items" ADD CONSTRAINT "tab_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_payments" ADD CONSTRAINT "tab_payments_tab_id_tabs_id_fk" FOREIGN KEY ("tab_id") REFERENCES "public"."tabs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_payments" ADD CONSTRAINT "tab_payments_taken_by_users_id_fk" FOREIGN KEY ("taken_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_rounds" ADD CONSTRAINT "tab_rounds_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_rounds" ADD CONSTRAINT "tab_rounds_tab_id_tabs_id_fk" FOREIGN KEY ("tab_id") REFERENCES "public"."tabs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_rounds" ADD CONSTRAINT "tab_rounds_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tabs" ADD CONSTRAINT "tabs_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tabs" ADD CONSTRAINT "tabs_spot_id_dining_spots_id_fk" FOREIGN KEY ("spot_id") REFERENCES "public"."dining_spots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tabs" ADD CONSTRAINT "tabs_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tabs" ADD CONSTRAINT "tabs_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dining_calls_open_uq" ON "dining_calls" USING btree ("spot_id") WHERE "dining_calls"."answered_at" is null;--> statement-breakpoint
CREATE INDEX "dining_calls_store_idx" ON "dining_calls" USING btree ("store_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "dining_settings_button_key_uq" ON "dining_settings" USING btree ("button_key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "dining_spots_token_uq" ON "dining_spots" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "dining_spots_name_uq" ON "dining_spots" USING btree ("store_id","kind","name");--> statement-breakpoint
CREATE UNIQUE INDEX "dining_staff_user_uq" ON "dining_staff" USING btree ("store_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dining_staff_invite_uq" ON "dining_staff" USING btree ("invite_hash");--> statement-breakpoint
CREATE INDEX "dining_staff_user_idx" ON "dining_staff" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tab_items_round_idx" ON "tab_items" USING btree ("round_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tab_payments_idempotency_uq" ON "tab_payments" USING btree ("tab_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "tab_rounds_idempotency_uq" ON "tab_rounds" USING btree ("tab_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "tab_rounds_tab_idx" ON "tab_rounds" USING btree ("tab_id");--> statement-breakpoint
CREATE INDEX "tab_rounds_kitchen_idx" ON "tab_rounds" USING btree ("store_id","created_at") WHERE "tab_rounds"."status" <> 'served';--> statement-breakpoint
CREATE INDEX "tab_rounds_menu_day_idx" ON "tab_rounds" USING btree ("store_id","menu_day");--> statement-breakpoint
CREATE UNIQUE INDEX "tabs_open_spot_uq" ON "tabs" USING btree ("spot_id") WHERE "tabs"."status" = 'open';--> statement-breakpoint
CREATE INDEX "tabs_store_idx" ON "tabs" USING btree ("store_id","status","closed_at");