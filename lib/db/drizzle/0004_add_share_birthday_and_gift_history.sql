-- Two more per-category sharing flags: birthday and gift-history. These are
-- sensitive by default, so they default to FALSE — existing users must opt in
-- explicitly. favoritesVisible (master switch) still gates everything.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_birthday"     boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "share_gift_history" boolean NOT NULL DEFAULT false;
