-- Gift wrapping (Task #41). Adds the cover-art theme id, the optional voice
-- memo object path, and the memo duration in seconds (capped at 30 by the
-- API). All three are nullable so existing gifts keep working unchanged.
ALTER TABLE "gifts" ADD COLUMN IF NOT EXISTS "cover_art_theme" text;
ALTER TABLE "gifts" ADD COLUMN IF NOT EXISTS "voice_memo_url" text;
ALTER TABLE "gifts" ADD COLUMN IF NOT EXISTS "voice_memo_seconds" integer;
