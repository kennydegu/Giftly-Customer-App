import { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable, menuItemsTable, usersTable } from "@workspace/db/schema";
import { eq, or, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import crypto from "crypto";
import {
  sendPushNotification,
  getPushTokenForUserId,
  getPushTokenForPhone,
} from "../lib/push";
import { sendSms } from "../lib/sms";

const router = Router();

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function generateRedemptionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateQrCode(giftId: string, secret: string): string {
  const payload = `${giftId}:${Date.now()}`;
  const hmac = crypto.createHmac("sha256", secret).update(payload).digest("hex").slice(0, 16);
  return `GB-${giftId}-${hmac}`.toUpperCase();
}

const FEE_PERCENT = Number(process.env.GIFT_FEE_PERCENT || "10");
const QR_SECRET = process.env.QR_SECRET || "giftbite-qr-secret-dev";

function formatGift(
  g: typeof giftsTable.$inferSelect,
  restaurantName?: string,
  restaurantAddress?: string,
  sender?: { name?: string | null } | null,
) {
  return {
    id: g.id,
    senderId: g.senderId,
    senderName: sender?.name || undefined,
    recipientPhone: g.recipientPhone,
    recipientId: g.recipientId,
    restaurantId: g.restaurantId,
    restaurantName: restaurantName || g.restaurantId,
    restaurantAddress: restaurantAddress || "",
    items: g.items as any[],
    message: g.message,
    occasion: g.occasion,
    subtotal: Number(g.subtotal),
    feeAmount: Number(g.feeAmount),
    feePercent: Number(g.feePercent),
    totalAmount: Number(g.totalAmount),
    status: g.status,
    qrCode: g.qrCode,
    redemptionCode: g.redemptionCode,
    expirationDate: g.expirationDate?.toISOString(),
    redeemedAt: g.redeemedAt?.toISOString(),
    createdAt: g.createdAt.toISOString(),
  };
}

router.get("/gifts", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const { type, status } = req.query as { type?: string; status?: string };

    let gifts = await db.select().from(giftsTable).where(
      type === "sent"
        ? eq(giftsTable.senderId, user.id)
        : type === "received"
        ? or(
            eq(giftsTable.recipientPhone, user.phone),
            eq(giftsTable.recipientId, user.id)
          )
        : or(
            eq(giftsTable.senderId, user.id),
            eq(giftsTable.recipientPhone, user.phone),
            eq(giftsTable.recipientId, user.id)
          )
    );

    if (status) {
      gifts = gifts.filter((g) => g.status === status);
    }

    const restaurantIds = [...new Set(gifts.map((g) => g.restaurantId))];
    const restaurants = await Promise.all(
      restaurantIds.map((id) =>
        db.select().from(restaurantsTable).where(eq(restaurantsTable.id, id)).limit(1).then((r) => r[0])
      )
    );
    const restaurantMap = Object.fromEntries(restaurants.filter(Boolean).map((r) => [r.id, r]));

    const senderIds = [...new Set(gifts.map((g) => g.senderId).filter(Boolean) as string[])];
    const senders = await Promise.all(
      senderIds.map((id) =>
        db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1).then((r) => r[0])
      )
    );
    const senderMap = Object.fromEntries(senders.filter(Boolean).map((s) => [s.id, s]));

    res.json({
      gifts: gifts.map((g) =>
        formatGift(
          g,
          restaurantMap[g.restaurantId]?.name,
          restaurantMap[g.restaurantId]?.address,
          g.senderId ? senderMap[g.senderId] : undefined,
        )
      ),
      total: gifts.length,
    });
  } catch (err) {
    req.log.error({ err }, "List gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/gifts", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const {
      recipientPhone, recipientName, restaurantId, items, message, occasion, paymentIntentId,
      // Tab-cover fields
      giftType, checkNumber, tabItems, tabSubtotal,
    } = req.body;

    if (!recipientPhone || !restaurantId) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }

    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, restaurantId))
      .limit(1);

    if (!restaurant) {
      res.status(404).json({ error: "Restaurant not found" });
      return;
    }

    let subtotal = 0;
    let giftItems: any[] = [];
    const isTab = giftType === "tab";

    if (isTab) {
      // Tab gift — items are pre-formatted, subtotal is provided
      if (!tabItems?.length || tabSubtotal === undefined) {
        res.status(400).json({ error: "tabItems and tabSubtotal required for tab gifts" });
        return;
      }
      giftItems = tabItems.map((i: any) => ({
        name: i.name,
        price: Number(i.price),
        quantity: Number(i.quantity) || 1,
        photo: i.photo || undefined,
      }));
      subtotal = Number(tabSubtotal);
    } else {
      // Menu gift — look up menu items
      if (!items?.length) {
        res.status(400).json({ error: "items required for menu gifts" });
        return;
      }

      const menuItems = await db
        .select()
        .from(menuItemsTable)
        .where(eq(menuItemsTable.restaurantId, restaurantId));

      const menuItemMap = Object.fromEntries(menuItems.map((m) => [m.id, m]));

      giftItems = items.map((i: any) => {
        const menuItem = menuItemMap[i.menuItemId];
        if (!menuItem) throw new Error(`Menu item ${i.menuItemId} not found`);
        const price = Number(menuItem.price);
        const qty = Number(i.quantity) || 1;
        subtotal += price * qty;
        return {
          menuItemId: i.menuItemId,
          name: menuItem.name,
          price,
          quantity: qty,
          photo: menuItem.photo,
        };
      });
    }

    const feeAmount = Math.round(subtotal * (FEE_PERCENT / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + feeAmount) * 100) / 100;
    const giftId = generateId();
    const redemptionCode = generateRedemptionCode();
    const qrCode = generateQrCode(giftId, QR_SECRET);
    const expirationDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

    const initialStatus = paymentIntentId ? "paid" : "pending";

    await db.insert(giftsTable).values({
      id: giftId,
      senderId: user.id,
      recipientPhone,
      recipientName: recipientName || null,
      restaurantId,
      items: giftItems,
      message,
      occasion,
      subtotal: subtotal.toFixed(2),
      feeAmount: feeAmount.toFixed(2),
      feePercent: FEE_PERCENT.toFixed(2),
      totalAmount: totalAmount.toFixed(2),
      status: initialStatus,
      qrCode,
      redemptionCode,
      stripePaymentIntentId: paymentIntentId,
      expirationDate,
      giftType: isTab ? "tab" : "menu",
      checkNumber: isTab ? (checkNumber || undefined) : undefined,
    });

    // Send SMS to recipient. Both gift types send the same friendly download
    // prompt so non-app recipients always get a clear way to claim their gift.
    // Failures are logged but never block the gift creation response.
    {
      const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
      const giftLink = `https://giftly.app/gift/${giftId}`;
      const senderName = user.name || "Someone";
      const what = isTab
        ? `is covering your tab at ${restaurant.name}`
        : `sent you a gift at ${restaurant.name}`;
      const smsBody = `${senderName} ${what} on Giftly! Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;
      void sendSms(recipientPhone, smsBody, req.log).catch((err) => {
        req.log.error({ err, recipientPhone }, "Gift SMS send threw");
      });
    }

    const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    // Fire-and-forget push notifications when the gift is created already paid.
    if (initialStatus === "paid") {
      const recipientLabel: string = recipientName || "your recipient";
      void (async () => {
        try {
          const senderToken = await getPushTokenForUserId(user.id);
          await sendPushNotification(senderToken, {
            title: "Gift sent! 🎁",
            body: `Your gift is on its way to ${recipientLabel}. They're going to love it.`,
            data: { type: "gift_sent", giftId },
          });
          const recipientToken = await getPushTokenForPhone(recipientPhone);
          await sendPushNotification(recipientToken, {
            title: "You've got a gift! 🎁",
            body: "Someone special sent you something. Tap to unwrap it.",
            data: { type: "gift_received", giftId },
          });
        } catch (e) {
          req.log.warn({ e }, "post-create push notifications failed");
        }
      })();
    }

    res.status(201).json({ gift: formatGift(gift, restaurant.name, restaurant.address, user) });
  } catch (err) {
    req.log.error({ err }, "Create gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/gifts/redeem", requireAuth, async (req, res) => {
  res.json({ message: "Use POST /gifts/redeem to redeem a gift" });
});

router.get("/gifts/:id", requireAuth, async (req, res) => {
  try {
    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, req.params.id))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, gift.restaurantId))
      .limit(1);

    const sender = gift.senderId
      ? (await db.select().from(usersTable).where(eq(usersTable.id, gift.senderId)).limit(1))[0]
      : undefined;

    res.json({ gift: formatGift(gift, restaurant?.name, restaurant?.address, sender) });
  } catch (err) {
    req.log.error({ err }, "Get gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/gifts/:id/qr", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, req.params.id))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    // Only recipient can view QR
    const isRecipient = gift.recipientPhone === user.phone || gift.recipientId === user.id;
    if (!isRecipient) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    if (gift.status === "redeemed") {
      res.status(400).json({ error: "Gift already redeemed" });
      return;
    }

    if (gift.expirationDate && gift.expirationDate < new Date()) {
      await db.update(giftsTable).set({ status: "expired" }).where(eq(giftsTable.id, gift.id));
      res.status(400).json({ error: "Gift expired" });
      return;
    }

    res.json({
      qrCode: gift.qrCode,
      redemptionCode: gift.redemptionCode,
      expirationDate: gift.expirationDate?.toISOString(),
      giftId: gift.id,
    });
  } catch (err) {
    req.log.error({ err }, "Get QR error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/gifts/redeem", requireAuth, async (req, res) => {
  try {
    const { qrCode, redemptionCode, restaurantId } = req.body;

    if (!restaurantId) {
      res.status(400).json({ success: false, message: "Restaurant ID required" });
      return;
    }

    let gift;
    if (qrCode) {
      const [found] = await db.select().from(giftsTable).where(eq(giftsTable.qrCode, qrCode)).limit(1);
      gift = found;
    } else if (redemptionCode) {
      const [found] = await db.select().from(giftsTable).where(eq(giftsTable.redemptionCode, redemptionCode)).limit(1);
      gift = found;
    }

    if (!gift) {
      res.json({ success: false, message: "Gift not found" });
      return;
    }

    if (gift.restaurantId !== restaurantId) {
      res.json({ success: false, message: "This gift is for a different restaurant", wrongRestaurant: true });
      return;
    }

    if (gift.status === "redeemed") {
      res.json({ success: false, message: "Gift already redeemed", alreadyRedeemed: true });
      return;
    }

    if (gift.expirationDate && gift.expirationDate < new Date()) {
      await db.update(giftsTable).set({ status: "expired" }).where(eq(giftsTable.id, gift.id));
      res.json({ success: false, message: "Gift has expired", expired: true });
      return;
    }

    const user = (req as any).user;
    await db.update(giftsTable).set({
      status: "redeemed",
      redeemedAt: new Date(),
      redeemedBy: user.id,
      redemptionMethod: qrCode ? "QR" : "manual",
    }).where(eq(giftsTable.id, gift.id));

    const [restaurant] = await db.select().from(restaurantsTable).where(eq(restaurantsTable.id, gift.restaurantId)).limit(1);
    const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, gift.id)).limit(1);
    const sender = updated.senderId
      ? (await db.select().from(usersTable).where(eq(usersTable.id, updated.senderId)).limit(1))[0]
      : undefined;

    // Notify the original sender that their gift was just redeemed.
    if (updated.senderId) {
      const recipientLabel = updated.recipientPhone
        ? `Your recipient`
        : "They";
      // Try to find the recipient's display name for warmer copy
      let recipientName: string | null = null;
      if (updated.recipientId) {
        const [recip] = await db.select().from(usersTable).where(eq(usersTable.id, updated.recipientId)).limit(1);
        recipientName = recip?.name || null;
      }
      if (!recipientName && updated.recipientPhone) {
        const [recip] = await db.select().from(usersTable).where(eq(usersTable.phone, updated.recipientPhone)).limit(1);
        recipientName = recip?.name || null;
      }
      const who = recipientName || recipientLabel;
      void (async () => {
        try {
          const senderToken = await getPushTokenForUserId(updated.senderId!);
          await sendPushNotification(senderToken, {
            title: "Gift redeemed! ✅",
            body: `${who} just used your gift. You made their day!`,
            data: { type: "gift_redeemed", giftId: updated.id },
          });
        } catch (e) {
          req.log.warn({ e }, "post-redeem push notification failed");
        }
      })();
    }

    res.json({
      success: true,
      message: "Gift redeemed successfully!",
      gift: formatGift(updated, restaurant?.name, restaurant?.address, sender),
    });
  } catch (err) {
    req.log.error({ err }, "Redeem gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
