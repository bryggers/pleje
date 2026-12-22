ALTER TABLE "aufgabe" ADD COLUMN "verschoben_bis" date;--> statement-breakpoint
ALTER TABLE "geraet" ADD COLUMN "aktiv" boolean DEFAULT true NOT NULL;