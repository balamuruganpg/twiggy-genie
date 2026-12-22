ALTER TABLE "confirmations" ADD COLUMN "approval_requested_at" timestamp with time zone;--> statement-breakpoint
-- Orders approved before this column existed would break the new check.
UPDATE "confirmations" SET "approval_requested_at" = "approved_at" WHERE "approved_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "confirmations" ADD CONSTRAINT "confirmations_asked_before_approved" CHECK ("confirmations"."approved_at" is null or "confirmations"."approval_requested_at" is not null);