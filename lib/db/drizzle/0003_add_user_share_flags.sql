-- Per-category sharing flags for the public-profile endpoint.
-- favoritesVisible (added in 0001) remains the master kill switch; these
-- four flags only take effect when it is true. All default to true so
-- existing users retain their current behavior.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_location"  boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_dietary"   boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_allergies" boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_favorites" boolean NOT NULL DEFAULT true;
