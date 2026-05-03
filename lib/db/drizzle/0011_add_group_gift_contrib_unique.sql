-- Add a UNIQUE constraint on group_gift_contributions.stripe_payment_intent_id.
--
-- This is the database-level guarantee that the contribute endpoint relies on
-- to be idempotent: a network retry of /group-gifts/:id/contribute with the
-- same succeeded Stripe PaymentIntent will hit error code 23505 on this index
-- instead of inserting a second row and double-crediting collected_amount.
--
-- Postgres allows multiple NULLs in a unique index, so existing pending rows
-- with NULL stripe_payment_intent_id are unaffected.

CREATE UNIQUE INDEX IF NOT EXISTS "group_gift_contributions_stripe_payment_intent_id_unique"
  ON "group_gift_contributions" ("stripe_payment_intent_id");
