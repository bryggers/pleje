ALTER TABLE "batteriewechsel" ADD COLUMN "vorher_am" date;--> statement-breakpoint
ALTER TABLE "batteriewechsel" ADD COLUMN "in_ha" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "batteriewechsel" ADD COLUMN "styr_buchung" text;