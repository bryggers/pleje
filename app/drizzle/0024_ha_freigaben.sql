ALTER TABLE "api_schluessel" ADD COLUMN "ha_freigaben" jsonb;
--> statement-breakpoint
UPDATE "api_schluessel" SET "ha_freigaben" = '{"namen":false,"kosten":false,"notizen":false}'::jsonb
WHERE "fuer" IS NULL AND "name" IN ('Home Assistant', 'Home Assistant (App)');
