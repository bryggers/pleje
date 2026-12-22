CREATE TABLE "api_schluessel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"hash" text NOT NULL,
	"anfang" text NOT NULL,
	"bereich" text DEFAULT 'haushalt' NOT NULL,
	"fuer" text,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_benutzt_am" timestamp with time zone,
	CONSTRAINT "api_schluessel_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "einladung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"angelegt_von" uuid NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_von" uuid,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "einladung_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "einstellung" (
	"schluessel" text PRIMARY KEY NOT NULL,
	"wert" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "haushalt" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"instanz_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" text
);
--> statement-breakpoint
CREATE TABLE "passwort_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "passwort_link_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "letzter_wert" double precision;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "letzter_wert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "zaehler_basis" double precision;--> statement-breakpoint
ALTER TABLE "batteriewechsel" ADD COLUMN "ueber" text;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "oidc_sub" text;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "ha_benutzer_id" text;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "passwort_hash" text;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "entfernt_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "benutzer_bild" ADD COLUMN "eigen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "erledigt" ADD COLUMN "zaehler_stand" double precision;--> statement-breakpoint
ALTER TABLE "erledigt" ADD COLUMN "ueber" text;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "link" text;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "instanz_id" text;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "gegenseitig" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD CONSTRAINT "api_schluessel_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_eingeloest_von_benutzer_id_fk" FOREIGN KEY ("eingeloest_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_oidc_sub_idx" ON "benutzer" USING btree ("oidc_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_ha_benutzer_id_idx" ON "benutzer" USING btree ("ha_benutzer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_lokal_name_idx" ON "benutzer" USING btree (lower("benutzername")) WHERE "benutzer"."passwort_hash" is not null;
--> statement-breakpoint
UPDATE "benutzer" SET "oidc_sub" = "authentik_sub";