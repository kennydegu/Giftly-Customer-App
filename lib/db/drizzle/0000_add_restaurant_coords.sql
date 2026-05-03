-- Adds latitude/longitude columns to restaurants for the Find-Nearby feature.
-- Idempotent so it is safe to apply against any environment that may already
-- have been updated via `drizzle-kit push`.
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "latitude" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "longitude" numeric(9, 6);
