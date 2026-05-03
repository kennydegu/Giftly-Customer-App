-- Birthday-scheduled gift delivery. `scheduled_for` holds the future delivery
-- date. While set with status='scheduled' the gift is charged but its SMS/push
-- notifications are suppressed until a daily worker fires on or after the
-- delivery date and transitions the row to status='paid'.
ALTER TABLE "gifts" ADD COLUMN IF NOT EXISTS "scheduled_for" timestamp;
