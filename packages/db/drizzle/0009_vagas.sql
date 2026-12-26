CREATE TYPE "public"."gig_application_status" AS ENUM('applied', 'chosen', 'declined', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."gig_contract" AS ENUM('autonomous', 'intermittent');--> statement-breakpoint
CREATE TABLE "gig_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gig_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"issues_invoice" boolean NOT NULL,
	"experience" text,
	"status" "gig_application_status" DEFAULT 'applied' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gigs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"role" text NOT NULL,
	"contract" "gig_contract" NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"pay" integer NOT NULL,
	"slots" integer NOT NULL,
	"meal" boolean NOT NULL,
	"transport" boolean NOT NULL,
	"needs_invoice" boolean NOT NULL,
	"notes" text,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gigs_values_ck" CHECK ("gigs"."pay" > 0 and "gigs"."slots" > 0 and "gigs"."ends_at" > "gigs"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "gig_applications" ADD CONSTRAINT "gig_applications_gig_id_gigs_id_fk" FOREIGN KEY ("gig_id") REFERENCES "public"."gigs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gig_applications" ADD CONSTRAINT "gig_applications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gigs" ADD CONSTRAINT "gigs_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gig_applications_person_uq" ON "gig_applications" USING btree ("gig_id","user_id");--> statement-breakpoint
CREATE INDEX "gig_applications_user_idx" ON "gig_applications" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "gigs_open_idx" ON "gigs" USING btree ("starts_at") WHERE "gigs"."cancelled_at" is null;--> statement-breakpoint
CREATE INDEX "gigs_store_idx" ON "gigs" USING btree ("store_id","ends_at");