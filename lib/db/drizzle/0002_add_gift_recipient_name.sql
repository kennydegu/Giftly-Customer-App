-- Adds recipient_name to gifts so we can show recently-gifted recipients
-- (with their display name) at the top of the contacts picker, even when the
-- recipient isn't in the device address book and isn't yet a Giftly user.
-- Idempotent so it is safe to apply against any environment that may already
-- have been updated via `drizzle-kit push`.

ALTER TABLE "gifts" ADD COLUMN IF NOT EXISTS "recipient_name" text;
