-- Group gifting / split-a-tab (Task #42). Adds the pool + contributions tables.
CREATE TABLE IF NOT EXISTS "group_gifts" (
  "id" text PRIMARY KEY NOT NULL,
  "organizer_id" text NOT NULL REFERENCES "users"("id"),
  "restaurant_id" text NOT NULL REFERENCES "restaurants"("id"),
  "items" jsonb NOT NULL,
  "recipient_phone" text NOT NULL,
  "recipient_name" text,
  "message" text,
  "occasion" text,
  "target_amount" numeric(10, 2) NOT NULL,
  "collected_amount" numeric(10, 2) NOT NULL DEFAULT '0',
  "status" text NOT NULL DEFAULT 'open',
  "share_code" text NOT NULL UNIQUE,
  "gift_id" text,
  "expiration_date" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "group_gift_contributions" (
  "id" text PRIMARY KEY NOT NULL,
  "group_gift_id" text NOT NULL REFERENCES "group_gifts"("id") ON DELETE CASCADE,
  "contributor_id" text NOT NULL REFERENCES "users"("id"),
  "amount" numeric(10, 2) NOT NULL,
  "stripe_payment_intent_id" text,
  "status" text NOT NULL DEFAULT 'pending',
  "created_at" timestamp NOT NULL DEFAULT now()
);
