import { Router } from "express";
import { db } from "@workspace/db";
import { menuItemsTable, giftsTable, paymentMethodsTable, usersTable } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { chargeOffSession, isStripeConfigured } from "../lib/stripe";
import {
  sendPushNotification,
  getPushTokenForUserId,
  getPushTokenForPhone,
} from "../lib/push";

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

router.post("/payments/gift/:giftId", requireAuth, async (req, res) => {
  try {
    const giftId = String(req.params.giftId);
    const { paymentMethodId } = req.body as { paymentMethodId?: string };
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
      status: "paid",
      stripePaymentIntentId: paymentIntentId,
    }).where(eq(giftsTable.id, giftId));

    const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    // Fire-and-forget push notifications now that the gift is paid.
    void (async () => {
      try {
        const senderToken = await getPushTokenForUserId(user.id);
        await sendPushNotification(senderToken, {
          title: "Gift sent! 🎁",
          body: `Your gift is on its way. They're going to love it.`,
          data: { type: "gift_sent", giftId },
        });
        const recipientToken = await getPushTokenForPhone(updated.recipientPhone);
        await sendPushNotification(recipientToken, {
          title: "You've got a gift! 🎁",
          body: "Someone special sent you something. Tap to unwrap it.",
          data: { type: "gift_received", giftId },
        });
      } catch (e) {
        req.log.warn({ e }, "post-payment push notifications failed");
      }
    })();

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
