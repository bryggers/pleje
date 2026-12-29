ALTER TABLE "batterie_stand" ADD COLUMN "quelle" text;--> statement-breakpoint
ALTER TABLE "batterie_stand" ADD COLUMN "entity" text;--> statement-breakpoint
ALTER TABLE "batterie_stand" ADD COLUMN "liest_aus" text;--> statement-breakpoint
-- Was hier steht, kam aus Battery Notes: Dieser Haushalt sieht weiter nur dessen Batterien, bis jemand es umstellt. Steht nur Altes da, hat er es längst entfernt.
INSERT INTO "einstellung" ("schluessel", "wert") SELECT 'batterien_alle', 'aus' WHERE EXISTS (SELECT 1 FROM "batterie_stand" WHERE "gesehen_am" > now() - interval '30 days') ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Bis hierher gab es für Saugroboter keine eigene Art, die Vorlage nahm „Sonstiges“.
UPDATE "geraet" SET "art" = 'saugroboter' WHERE "art" = 'sonstiges' AND "name" = 'Saugroboter';
