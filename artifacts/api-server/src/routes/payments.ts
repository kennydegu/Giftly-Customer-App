import { Router } from "express";
import { db } from "@workspace/db";
import { menuItemsTable, giftsTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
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
    const { giftId } = req.params;
    const { paymentMethod, cardLast4 } = req.body;
    const user = (req as any).user;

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

    let paymentIntentId: string;

    if (process.env.STRIPE_SECRET_KEY) {
      const response = await fetch("https://api.stripe.com/v1/payment_intents", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          amount: totalCents.toString(),
          currency: "usd",
          "automatic_payment_methods[enabled]": "true",
          "metadata[giftId]": giftId,
          "metadata[feeAmount]": gift.feeAmount.toString(),
        }).toString(),
      });
      const intent = await response.json() as any;
      if (!response.ok) {
        res.status(400).json({ error: intent.error?.message || "Payment error" });
        return;
      }
      paymentIntentId = intent.id;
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
