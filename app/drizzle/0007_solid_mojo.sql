CREATE TABLE "aufgabe_foto" (
	"id" serial PRIMARY KEY NOT NULL,
	"aufgabe_id" integer NOT NULL,
	"daten" "bytea" NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "anleitung" text;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "teilenummer" text;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD COLUMN "material_url" text;--> statement-breakpoint
ALTER TABLE "aufgabe_foto" ADD CONSTRAINT "aufgabe_foto_aufgabe_id_aufgabe_id_fk" FOREIGN KEY ("aufgabe_id") REFERENCES "public"."aufgabe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aufgabe_foto_idx" ON "aufgabe_foto" USING btree ("aufgabe_id");