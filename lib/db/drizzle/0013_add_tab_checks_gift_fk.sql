-- Defensive: clear any orphaned references before adding the constraint so the
-- ALTER can't fail on pre-existing bad data (in practice the column is never
-- written yet, so this is a no-op).
UPDATE "tab_checks" SET "covered_by_gift_id" = NULL
WHERE "covered_by_gift_id" IS NOT NULL
  AND "covered_by_gift_id" NOT IN (SELECT "id" FROM "gifts");
--> statement-breakpoint
ALTER TABLE "tab_checks"
  ADD CONSTRAINT "tab_checks_covered_by_gift_id_gifts_id_fk"
  FOREIGN KEY ("covered_by_gift_id") REFERENCES "public"."gifts"("id")
  ON DELETE set null ON UPDATE no action;
