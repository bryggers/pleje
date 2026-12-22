CREATE TABLE "aufgabe" (
	"id" serial PRIMARY KEY NOT NULL,
	"geraet_id" integer NOT NULL,
	"titel" text NOT NULL,
	"art" text NOT NULL,
	"intervall_wert" smallint,
	"intervall_einheit" text,
	"start_am" date,
	"monate" smallint[],
	"entity" text,
	"schwelle" real,
	"richtung" text,
	"vorwarnung" real,
	"einheit" text,
	"wichtig" boolean DEFAULT false NOT NULL,
	"aktiv" boolean DEFAULT true NOT NULL,
	"notiz" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batteriewechsel" (
	"id" serial PRIMARY KEY NOT NULL,
	"ha_geraet_id" text NOT NULL,
	"name" text NOT NULL,
	"zelltyp" text,
	"anzahl" smallint,
	"am" date NOT NULL,
	"benutzer_id" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benutzer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"authentik_sub" text NOT NULL,
	"benutzername" text NOT NULL,
	"anzeigename" text NOT NULL,
	"email" text,
	"bild_url" text,
	"abgeglichen_am" timestamp with time zone,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_gesehen_am" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "benutzer_bild" (
	"benutzer_id" uuid PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"daten" "bytea" NOT NULL,
	"etag" text,
	"geholt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "erledigt" (
	"id" serial PRIMARY KEY NOT NULL,
	"aufgabe_id" integer NOT NULL,
	"am" date NOT NULL,
	"notiz" text,
	"kosten_cent" integer,
	"quelle" text DEFAULT 'hand' NOT NULL,
	"benutzer_id" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geraet" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"raum_id" integer,
	"art" text DEFAULT 'sonstiges' NOT NULL,
	"gekauft_am" date,
	"garantie_bis" date,
	"paperless_id" integer,
	"handbuch_url" text,
	"ha_geraet_id" text,
	"notiz" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raum" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"reihenfolge" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sitzung" (
	"id" text PRIMARY KEY NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"refresh_token" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_geraet_id_geraet_id_fk" FOREIGN KEY ("geraet_id") REFERENCES "public"."geraet"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batteriewechsel" ADD CONSTRAINT "batteriewechsel_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benutzer_bild" ADD CONSTRAINT "benutzer_bild_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erledigt" ADD CONSTRAINT "erledigt_aufgabe_id_aufgabe_id_fk" FOREIGN KEY ("aufgabe_id") REFERENCES "public"."aufgabe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erledigt" ADD CONSTRAINT "erledigt_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "geraet" ADD CONSTRAINT "geraet_raum_id_raum_id_fk" FOREIGN KEY ("raum_id") REFERENCES "public"."raum"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitzung" ADD CONSTRAINT "sitzung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aufgabe_geraet_idx" ON "aufgabe" USING btree ("geraet_id");--> statement-breakpoint
CREATE INDEX "batteriewechsel_geraet_idx" ON "batteriewechsel" USING btree ("ha_geraet_id","am");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_sub_idx" ON "benutzer" USING btree ("authentik_sub");--> statement-breakpoint
CREATE INDEX "erledigt_aufgabe_am_idx" ON "erledigt" USING btree ("aufgabe_id","am");--> statement-breakpoint
CREATE INDEX "geraet_raum_idx" ON "geraet" USING btree ("raum_id");--> statement-breakpoint
CREATE INDEX "sitzung_benutzer_idx" ON "sitzung" USING btree ("benutzer_id");