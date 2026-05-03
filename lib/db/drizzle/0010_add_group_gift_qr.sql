ALTER TABLE "group_gifts" ADD COLUMN IF NOT EXISTS "qr_code" text;
ALTER TABLE "group_gifts" ADD COLUMN IF NOT EXISTS "redemption_code" text;
