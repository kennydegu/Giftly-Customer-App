// Stripe webhook receiver. Reconciles gift state asynchronously so a charge is
// never "lost" if the client dies between Stripe confirming the payment and our
// POST /payments/gift/:id call. This is the server-side source of truth that
// recovers gifts stuck in `pending` and records dashboard-initiated refunds.
//
// Mounted in app.ts BEFORE express.json() with a raw body parser, because
// signature verification must hash the exact bytes Stripe sent.

import express, { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable } from "@workspace/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { announceGiftPaid } from "../lib/gift-notifications";
import { constructStripeEvent, StripeSignatureError } from "../lib/stripe-webhook";

const router = Router();

async function handlePaymentIntentSucceeded(
  pi: Record<string, any>,
  log: import("pino").Logger,
): Promise<void> {
  const giftId = pi.metadata?.giftId;

  // Group-gift contributions reconcile themselves via the contribution endpoint
  // (idempotent on a unique stripePaymentIntentId), so we don't touch the pool
  // accounting here — just acknowledge.
  if (!giftId && pi.metadata?.groupGiftId) {
    log.info({ groupGiftId: pi.metadata.groupGiftId, pi: pi.id }, "webhook: group-gift PI, handled by contribution flow");
    return;
  }
  if (!giftId) {
    log.info({ pi: pi.id }, "webhook: payment_intent.succeeded without giftId metadata, ignoring");
    return;
  }

  // Flip pending → paid atomically. A no-op (0 rows) means it was already
  // finalized synchronously or by a prior delivery of this event — either way we
  // must not re-announce. Scheduled gifts are intentionally left alone; the
  // birthday worker announces those on the delivery date.
  const [updated] = await db
    .update(giftsTable)
    .set({ status: "paid", stripePaymentIntentId: pi.id })
    .where(and(eq(giftsTable.id, giftId), eq(giftsTable.status, "pending")))
    .returning();

  if (!updated) {
    log.info({ giftId, pi: pi.id }, "webhook: gift not pending, no reconciliation needed");
    return;
  }

  log.warn({ giftId, pi: pi.id }, "webhook: recovered a gift stuck in pending → paid");

  const [restaurant] = await db
    .select()
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, updated.restaurantId))
    .limit(1);

  await announceGiftPaid({
    giftId,
    senderUserId: updated.senderId ?? "",
    senderName: null,
    recipientPhone: updated.recipientPhone,
    restaurantName: restaurant?.name || "the restaurant",
    isTab: updated.giftType === "tab",
    log,
  });
}

async function handleChargeRefunded(
  charge: Record<string, any>,
  log: import("pino").Logger,
): Promise<void> {
  const piId = charge.payment_intent;
  if (!piId || typeof piId !== "string") {
    log.info({ charge: charge.id }, "webhook: charge.refunded without payment_intent, ignoring");
    return;
  }
  const [updated] = await db
    .update(giftsTable)
    .set({ status: "refunded" })
    .where(and(eq(giftsTable.stripePaymentIntentId, piId), ne(giftsTable.status, "refunded")))
    .returning();
  if (updated) {
    log.warn({ giftId: updated.id, pi: piId }, "webhook: marked gift refunded from charge.refunded");
  } else {
    log.info({ pi: piId }, "webhook: charge.refunded — no matching un-refunded gift");
  }
}

router.post(
  "/webhooks/stripe",
  express.raw({ type: "*/*" }),
  async (req, res) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
      req.log.error("webhook: STRIPE_WEBHOOK_SECRET not configured, cannot verify");
      res.status(500).json({ error: "Webhook not configured" });
      return;
    }

    let event;
    try {
      event = constructStripeEvent(req.body as Buffer, req.header("stripe-signature"), secret);
    } catch (err) {
      if (err instanceof StripeSignatureError) {
        req.log.warn({ reason: err.message }, "webhook: signature verification failed");
        res.status(400).json({ error: `Webhook signature verification failed: ${err.message}` });
        return;
      }
      throw err;
    }

    // Process idempotently. On an unexpected processing error we return 500 so
    // Stripe retries (it backs off for up to ~3 days); on success we 200.
    try {
      switch (event.type) {
        case "payment_intent.succeeded":
          await handlePaymentIntentSucceeded(event.data.object, req.log);
          break;
        case "charge.refunded":
          await handleChargeRefunded(event.data.object, req.log);
          break;
        case "payment_intent.payment_failed":
          req.log.warn(
            { pi: event.data.object?.id, giftId: event.data.object?.metadata?.giftId },
            "webhook: payment_intent.payment_failed (gift left pending)",
          );
          break;
        default:
          req.log.info({ type: event.type }, "webhook: unhandled event type");
      }
    } catch (err) {
      req.log.error({ err, type: event.type }, "webhook: processing failed, asking Stripe to retry");
      res.status(500).json({ error: "Webhook processing failed" });
      return;
    }

    res.json({ received: true });
  },
);

export default router;
