-- Per-user notification preferences synced across devices.
-- Push, SMS and email channels each get individual flags so users can
-- silence categories they don't want without disabling everything. Defaults
-- match the mobile-app DEFAULT_PREFS so existing users see no behavior change.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_push_gift_received"      boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_push_order_status"       boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_push_occasions"          boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_push_recommendations"    boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_push_announcements"      boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_sms_order_confirmations" boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_sms_delivery_updates"    boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_email_receipts"          boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_email_weekly_digest"     boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_email_promotions"        boolean NOT NULL DEFAULT false;
