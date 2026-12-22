ALTER TABLE "material" ADD COLUMN "einheit" text;--> statement-breakpoint
ALTER TABLE "material" ADD COLUMN "geraet_id" integer;--> statement-breakpoint
ALTER TABLE "material" ADD CONSTRAINT "material_geraet_id_geraet_id_fk" FOREIGN KEY ("geraet_id") REFERENCES "public"."geraet"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Bisher stand es bei dem Gerät, dessen Aufgabe am selben Zähler hängt. Das gilt jetzt als eingetragen.
UPDATE "material" SET "geraet_id" = (
	SELECT a."geraet_id" FROM "aufgabe" a JOIN "geraet" g ON g."id" = a."geraet_id"
	WHERE a."aktiv" AND g."aktiv" AND a."entity" = "material"."entity" ORDER BY a."id" LIMIT 1
) WHERE "entity" IS NOT NULL;
