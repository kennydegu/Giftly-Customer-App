-- Adds account-detail columns to users and creates favorites join tables.
-- Idempotent so it is safe to apply against any environment that may already
-- have been updated via `drizzle-kit push`.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "country" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "city" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "birthday" date;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dietary_preferences" text[];--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "allergies" text[];--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "favorites_visible" boolean DEFAULT true;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "user_favorite_restaurants" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "restaurant_id" text NOT NULL REFERENCES "restaurants"("id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "restaurant_id")
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "user_favorite_menu_items" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "menu_item_id" text NOT NULL REFERENCES "menu_items"("id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "menu_item_id")
);
