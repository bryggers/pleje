CREATE TABLE "sprung_verworfen" (
	"aufgabe_id" integer NOT NULL,
	"am" date NOT NULL,
	CONSTRAINT "sprung_verworfen_aufgabe_id_am_pk" PRIMARY KEY("aufgabe_id","am")
);
--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD COLUMN "ueber_id" uuid;--> statement-breakpoint
ALTER TABLE "erledigt" ADD COLUMN "verschoben_bis" date;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "geliehen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "nachholen" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "sprung_verworfen" ADD CONSTRAINT "sprung_verworfen_aufgabe_id_aufgabe_id_fk" FOREIGN KEY ("aufgabe_id") REFERENCES "public"."aufgabe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD CONSTRAINT "api_schluessel_ueber_id_api_schluessel_id_fk" FOREIGN KEY ("ueber_id") REFERENCES "public"."api_schluessel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ab jetzt steht hier nur noch der SHA-256 der Sitzungs-ID. Umrechnen, damit alle angemeldet bleiben.
UPDATE "sitzung" SET "id" = encode(sha256(convert_to("id", 'UTF8')), 'hex');