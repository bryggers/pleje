CREATE TABLE "bestellung" (
	"id" serial PRIMARY KEY NOT NULL,
	"material_id" integer NOT NULL,
	"menge" smallint NOT NULL,
	"bestellt_am" date NOT NULL,
	"angekommen_am" date,
	"erledigt_id" integer,
	"benutzer_id" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"bestand" integer,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "styr_zugang" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"url" text,
	"schluessel" text,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "material_id" integer;--> statement-breakpoint
ALTER TABLE "erledigt" ADD COLUMN "material_id" integer;--> statement-breakpoint
ALTER TABLE "erledigt" ADD COLUMN "material_menge" smallint;--> statement-breakpoint
ALTER TABLE "bestellung" ADD CONSTRAINT "bestellung_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bestellung" ADD CONSTRAINT "bestellung_erledigt_id_erledigt_id_fk" FOREIGN KEY ("erledigt_id") REFERENCES "public"."erledigt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bestellung" ADD CONSTRAINT "bestellung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bestellung_material_idx" ON "bestellung" USING btree ("material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "material_name_idx" ON "material" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "erledigt" ADD CONSTRAINT "erledigt_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "material" ("name") SELECT min("material_name") FROM "aufgabe" WHERE "material_name" IS NOT NULL GROUP BY lower(regexp_replace(trim("material_name"), '\s+', ' ', 'g'));--> statement-breakpoint
UPDATE "aufgabe" SET "material_id" = "material"."id" FROM "material" WHERE lower(regexp_replace(trim("aufgabe"."material_name"), '\s+', ' ', 'g')) = lower(regexp_replace(trim("material"."name"), '\s+', ' ', 'g'));
