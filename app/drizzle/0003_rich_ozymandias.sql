CREATE TABLE "push_anmeldung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"endpunkt" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"geraetename" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_benutzt_am" timestamp with time zone,
	"letzter_fehler" text
);
--> statement-breakpoint
CREATE TABLE "versand" (
	"schluessel" text PRIMARY KEY NOT NULL,
	"am" timestamp with time zone DEFAULT now() NOT NULL,
	"ergebnis" text
);
--> statement-breakpoint
ALTER TABLE "push_anmeldung" ADD CONSTRAINT "push_anmeldung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "push_anmeldung_endpunkt" ON "push_anmeldung" USING btree ("endpunkt");