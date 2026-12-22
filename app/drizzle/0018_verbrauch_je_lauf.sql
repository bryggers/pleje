ALTER TABLE "material" ADD COLUMN "entity" text;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "letzter_wert" double precision;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "letzter_wert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "erinnern_ab" smallint;