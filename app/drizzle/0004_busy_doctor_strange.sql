ALTER TABLE "aufgabe" ADD COLUMN "bezug_aufgabe_id" integer;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "vorlauf_tage" smallint;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_bezug_aufgabe_id_aufgabe_id_fk" FOREIGN KEY ("bezug_aufgabe_id") REFERENCES "public"."aufgabe"("id") ON DELETE set null ON UPDATE no action;