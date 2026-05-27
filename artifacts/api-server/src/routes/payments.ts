import { Router } from "express";
import { db } from "@workspace/db";
import { menuItemsTable, giftsTable, paymentMethodsTable, usersTable, restaurantsTable } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import type { Logger } from "pino";
import { requireAuth } from "../lib/auth";
import {
  chargeOffSession,
  createPaymentIntent,
  getOrCreateStripeCustomer,
  isStripeConfigured,
  retrievePaymentIntent,
} from "../lib/stripe";
import {
  sendPushToUserIfAllowed,
  sendPushToPhoneIfAllowed,
  sendSmsToPhoneIfAllowed,
} from "../lib/notification-prefs";

/**
 * Fire-and-forget recipient SMS + sender/recipient push notifications after a
 * gift has been confirmed `paid`. This is the SINGLE place that announces a
 * non-scheduled gift to the recipient — POST /api/gifts no longer sends any
 * recipient SMS, because a gift in `pending` status hasn't actually been
 * charged yet.
 */
function announceGiftPaid(opts: {
  giftId: string;
  senderUserId: string;
  senderName: string | null;
  recipientPhone: string;
  restaurantName: string;
  isTab: boolean;
  log: Logger;
}) {
  const { giftId, senderUserId, senderName, recipientPhone, restaurantName, isTab, log } = opts;
  const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
  const giftLink = `https://giftly.app/gift/${giftId}`;
  const who = senderName || "Someone";
  const what = isTab
    ? `is covering your tab at ${restaurantName}`
    : `sent you a gift at ${restaurantName}`;
  const smsBody = `${who} ${what} on Giftly! Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;

  void sendSmsToPhoneIfAllowed(recipientPhone, "sms_orderConfirmations", smsBody, log).catch(
    (err) => log.error({ err, recipientPhone }, "Gift SMS send threw"),
  );
  void (async () => {
    try {
      await sendPushToUserIfAllowed(senderUserId, "push_orderStatus", {
        title: "Gift sent! 🎁",
        body: `Your gift is on its way. They're going to love it.`,
        data: { type: "gift_sent", giftId },
      });
      await sendPushToPhoneIfAllowed(recipientPhone, "push_giftReceived", {
        title: "You've got a gift! 🎁",
        body: "Someone special sent you something. Tap to unwrap it.",
        data: { type: "gift_received", giftId },
      });
    } catch (e) {
      log.warn({ e }, "post-payment push notifications failed");
    }
  })();
}

const router = Router();

const FEE_PERCENT = Number(process.env.GIFT_FEE_PERCENT || "10");

router.post("/payments/create-intent", requireAuth, async (req, res) => {
  try {
    const { restaurantId, items } = req.body;

    if (!restaurantId || !items?.length) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }

    const menuItems = await Promise.all(
      items.map((item: any) =>
        db.select().from(menuItemsTable).where(eq(menuItemsTable.id, item.menuItemId)).limit(1).then((r) => r[0])
      )
    );

    let subtotal = 0;
    for (let i = 0; i < items.length; i++) {
      const menuItem = menuItems[i];
      if (!menuItem) {
        res.status(404).json({ error: `Menu item ${items[i].menuItemId} not found` });
        return;
      }
      subtotal += Number(menuItem.price) * (Number(items[i].quantity) || 1);
    }

    const feeAmount = Math.round(subtotal * (FEE_PERCENT / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + feeAmount) * 100) / 100;
    const totalCents = Math.round(totalAmount * 100);

    // If Stripe is configured, create real payment intent
    if (process.env.STRIPE_SECRET_KEY) {
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      const response = await fetch("https://api.stripe.com/v1/payment_intents", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          amount: totalCents.toString(),
          currency: "usd",
          "automatic_payment_methods[enabled]": "true",
          "metadata[restaurantId]": restaurantId,
          "metadata[feeAmount]": feeAmount.toFixed(2),
          "metadata[subtotal]": subtotal.toFixed(2),
        }).toString(),
      });

      const intent = await response.json() as any;

      if (!response.ok) {
        req.log.error({ intent }, "Stripe error");
        res.status(400).json({ error: intent.error?.message || "Payment error" });
        return;
      }

      res.json({
        clientSecret: intent.client_secret,
        paymentIntentId: intent.id,
        subtotal,
        feeAmount,
        totalAmount,
        feePercent: FEE_PERCENT,
      });
    } else {
      // Dev mode: return mock intent
      res.json({
        clientSecret: `pi_mock_${Date.now()}_secret_mock`,
        paymentIntentId: `pi_mock_${Date.now()}`,
        subtotal,
        feeAmount,
        totalAmount,
        feePercent: FEE_PERCENT,
      });
    }
  } catch (err) {
    req.log.error({ err }, "Create payment intent error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// Create a PaymentIntent for the gift's total. Used by wallet (Apple Pay /
// Google Pay) flows where the client confirms the payment directly with
// Stripe and then asks us to verify + finalize the gift.
router.post("/payments/gift/:giftId/payment-intent", requireAuth, async (req, res) => {
  try {
    const giftId = String(req.params.giftId);
    const user = (req as any).user as typeof usersTable.$inferSelect;

    const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);
    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }
    if (gift.senderId !== user.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (gift.status !== "pending") {
      res.status(400).json({ error: "Gift already paid or invalid status" });
      return;
    }

    const totalCents = Math.round(Number(gift.totalAmount) * 100);

    if (!isStripeConfigured()) {
      // Mock mode: return a fake clientSecret. The mobile wallet flow won't
      // work without a real publishable key, but this keeps the API shape
      // consistent and lets dev callers exercise the endpoint.
      res.json({
        clientSecret: `pi_mock_${Date.now()}_secret_mock`,
        paymentIntentId: `pi_mock_${Date.now()}`,
        publishableKey: null,
        amount: totalCents,
        currency: "usd",
      });
      return;
    }

    const customerId = await getOrCreateStripeCustomer({
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
      stripeCustomerId: user.stripeCustomerId,
    });

    const intent = await createPaymentIntent({
      customerId,
      amountCents: totalCents,
      metadata: {
        giftId,
        feeAmount: String(gift.feeAmount),
        userId: user.id,
      },
    });

    res.json({
      clientSecret: intent.client_secret,
      paymentIntentId: intent.id,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
      amount: totalCents,
      currency: "usd",
    });
  } catch (err: any) {
    req.log.error({ err: err?.stripe || err }, "create gift payment intent error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

router.post("/payments/gift/:giftId", requireAuth, async (req, res) => {
  try {
    const giftId = String(req.params.giftId);
    const { paymentMethodId, paymentIntentId: clientPaymentIntentId } =
      req.body as { paymentMethodId?: string; paymentIntentId?: string };
    const user = (req as any).user as typeof usersTable.$inferSelect;

    const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    if (gift.senderId !== user.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    // Allow charging both `pending` (immediate) and `scheduled` (birthday-
    // delivery) gifts. A scheduled gift gets charged now but stays in
    // `scheduled` status — the daily worker flips it to `paid` and fires
    // the SMS/push on the delivery date.
    if (gift.status !== "pending" && gift.status !== "scheduled") {
      res.status(400).json({ error: "Gift already paid or invalid status" });
      return;
    }
    const wasScheduled = gift.status === "scheduled";

    const totalCentsExpected = Math.round(Number(gift.totalAmount) * 100);

    // Wallet (Apple Pay / Google Pay) flow: the client confirmed a
    // PaymentIntent we created via /payments/gift/:giftId/payment-intent.
    // Verify it on the server before marking the gift paid.
    if (clientPaymentIntentId && !paymentMethodId) {
      let walletPaymentIntentId = clientPaymentIntentId;

      if (isStripeConfigured()) {
        if (clientPaymentIntentId.startsWith("pi_mock_")) {
          res.status(400).json({ error: "Mock payment intent not allowed in live mode" });
          return;
        }
        try {
          const intent = await retrievePaymentIntent(clientPaymentIntentId);
          if (intent.status !== "succeeded") {
            res.status(402).json({ error: `Payment ${intent.status}`, paymentIntentId: intent.id });
            return;
          }
          if (intent.metadata?.giftId !== giftId) {
            req.log.warn(
              { userId: user.id, giftId, intentGiftId: intent.metadata?.giftId, paymentIntentId: intent.id },
              "PaymentIntent gift mismatch",
            );
            res.status(403).json({ error: "PaymentIntent does not belong to this gift" });
            return;
          }
          if (Math.round(intent.amount) !== totalCentsExpected) {
            res.status(400).json({ error: "PaymentIntent amount mismatch" });
            return;
          }
          if (
            user.stripeCustomerId &&
            !user.stripeCustomerId.startsWith("cus_mock_") &&
            intent.customer &&
            intent.customer !== user.stripeCustomerId
          ) {
            res.status(403).json({ error: "PaymentIntent customer mismatch" });
            return;
          }
          walletPaymentIntentId = intent.id;
        } catch (err: any) {
          req.log.error({ err: err?.stripe || err }, "Stripe wallet verify failed");
          res.status(402).json({ error: err.message || "Payment verification failed" });
          return;
        }
      }

      // Scheduled gifts stay in `scheduled` status after charge; the daily
      // birthday-delivery worker will flip them to `paid` on the delivery
      // date and fire notifications then.
      await db.update(giftsTable).set({
        status: wasScheduled ? "scheduled" : "paid",
        stripePaymentIntentId: walletPaymentIntentId,
      }).where(eq(giftsTable.id, giftId));

      const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

      if (!wasScheduled) {
        const [restaurant] = await db
          .select()
          .from(restaurantsTable)
          .where(eq(restaurantsTable.id, updated.restaurantId))
          .limit(1);
        announceGiftPaid({
          giftId,
          senderUserId: user.id,
          senderName: user.name,
          recipientPhone: updated.recipientPhone,
          restaurantName: restaurant?.name || "the restaurant",
          isTab: updated.giftType === "tab",
          log: req.log,
        });
      }

      res.json({
        success: true,
        paymentIntentId: walletPaymentIntentId,
        wallet: true,
        gift: {
          id: updated.id,
          status: updated.status,
          totalAmount: Number(updated.totalAmount),
        },
      });
      return;
    }

    // Resolve which saved payment method to charge.
    let savedPm: typeof paymentMethodsTable.$inferSelect | undefined;
    if (paymentMethodId) {
      const [row] = await db
        .select()
        .from(paymentMethodsTable)
        .where(and(eq(paymentMethodsTable.id, paymentMethodId), eq(paymentMethodsTable.userId, user.id)))
        .limit(1);
      savedPm = row;
    } else {
      const [row] = await db
        .select()
        .from(paymentMethodsTable)
        .where(and(eq(paymentMethodsTable.userId, user.id), eq(paymentMethodsTable.isDefault, true)))
        .limit(1);
      savedPm = row;
    }

    if (!savedPm) {
      res.status(400).json({ error: "No saved payment method. Add a card first." });
      return;
    }

    const totalCents = Math.round(Number(gift.totalAmount) * 100);

    let paymentIntentId: string;

    if (isStripeConfigured()) {
      // In a real Stripe environment, never silently mock-charge a legacy
      // demo card. Force the user to re-add the card via PaymentSheet.
      if (savedPm.stripePaymentMethodId.startsWith("pm_mock_")) {
        res.status(400).json({
          error: "This saved card is from demo mode and can't be charged. Please remove it and add a new card.",
        });
        return;
      }
      if (!user.stripeCustomerId || user.stripeCustomerId.startsWith("cus_mock_")) {
        res.status(400).json({ error: "Missing Stripe customer for user" });
        return;
      }
      try {
        const intent = await chargeOffSession({
          customerId: user.stripeCustomerId,
          paymentMethodId: savedPm.stripePaymentMethodId,
          amountCents: totalCents,
          metadata: {
            giftId,
            feeAmount: String(gift.feeAmount),
            userId: user.id,
          },
        });
        if (intent.status !== "succeeded") {
          res.status(402).json({ error: `Payment ${intent.status}`, paymentIntentId: intent.id });
          return;
        }
        paymentIntentId = intent.id;
      } catch (err: any) {
        req.log.error({ err: err?.stripe || err }, "Stripe charge failed");
        res.status(402).json({ error: err.message || "Payment failed" });
        return;
      }
    } else {
      paymentIntentId = `pi_mock_${Date.now()}`;
    }

    await db.update(giftsTable).set({
      status: wasScheduled ? "scheduled" : "paid",
      stripePaymentIntentId: paymentIntentId,
    }).where(eq(giftsTable.id, giftId));

    const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    // Recipient SMS + sender/recipient push, now that the charge succeeded.
    // Scheduled gifts stay quiet — the birthday-delivery worker announces those.
    if (!wasScheduled) {
      const [restaurant] = await db
        .select()
        .from(restaurantsTable)
        .where(eq(restaurantsTable.id, updated.restaurantId))
        .limit(1);
      announceGiftPaid({
        giftId,
        senderUserId: user.id,
        senderName: user.name,
        recipientPhone: updated.recipientPhone,
        restaurantName: restaurant?.name || "the restaurant",
        isTab: updated.giftType === "tab",
        log: req.log,
      });
    }

    res.json({
      success: true,
      paymentIntentId,
      paymentMethodId: savedPm.id,
      cardLast4: savedPm.last4,
      gift: {
        id: updated.id,
        status: updated.status,
        totalAmount: Number(updated.totalAmount),
      },
    });
  } catch (err) {
    req.log.error({ err }, "Gift payment error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
