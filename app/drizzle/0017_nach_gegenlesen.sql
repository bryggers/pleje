CREATE TABLE "batterie_stand" (
	"ha_geraet_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"zelltyp" text,
	"anzahl" smallint,
	"stand" smallint NOT NULL,
	"am" timestamp with time zone NOT NULL,
	"gesehen_am" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "angelegt_von" uuid;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "ueber_id" uuid;--> statement-breakpoint
ALTER TABLE "zugang" ADD CONSTRAINT "zugang_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zugang" ADD CONSTRAINT "zugang_ueber_id_api_schluessel_id_fk" FOREIGN KEY ("ueber_id") REFERENCES "public"."api_schluessel"("id") ON DELETE set null ON UPDATE no action;