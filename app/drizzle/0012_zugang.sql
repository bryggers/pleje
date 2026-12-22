CREATE TABLE "zugang" (
	"dienst" text PRIMARY KEY NOT NULL,
	"url" text,
	"schluessel" text,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "zugang" ("dienst", "url", "schluessel", "geaendert_am") SELECT 'styr', "url", "schluessel", "geaendert_am" FROM "styr_zugang";