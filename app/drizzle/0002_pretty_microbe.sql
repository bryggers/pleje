ALTER TABLE "batteriewechsel" ADD COLUMN "quelle" text DEFAULT 'hand' NOT NULL;--> statement-breakpoint
ALTER TABLE "batteriewechsel" ADD COLUMN "verworfen" boolean DEFAULT false NOT NULL;