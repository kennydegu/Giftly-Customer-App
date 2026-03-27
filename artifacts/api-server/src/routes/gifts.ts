import { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable, menuItemsTable, usersTable } from "@workspace/db/schema";
import { eq, or, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import crypto from "crypto";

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

function formatGift(g: typeof giftsTable.$inferSelect, restaurantName?: string, restaurantAddress?: string) {
  return {
    id: g.id,
    senderId: g.senderId,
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

    res.json({
      gifts: gifts.map((g) =>
        formatGift(g, restaurantMap[g.restaurantId]?.name, restaurantMap[g.restaurantId]?.address)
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
    const { recipientPhone, recipientName, restaurantId, items, message, occasion, paymentIntentId } = req.body;

    if (!recipientPhone || !restaurantId || !items?.length) {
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

    // Look up menu items
    const menuItemIds = items.map((i: any) => i.menuItemId);
    const menuItems = await db
      .select()
      .from(menuItemsTable)
      .where(eq(menuItemsTable.restaurantId, restaurantId));

    const menuItemMap = Object.fromEntries(menuItems.map((m) => [m.id, m]));

    let subtotal = 0;
    const giftItems = items.map((i: any) => {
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
      recipientId: recipientName ? undefined : undefined,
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
    });

    // Send SMS to recipient if Twilio is configured
    if (process.env.TWILIO_ACCOUNT_SID) {
      const smsBody = `${user.name || "Someone"} sent you a gift at ${restaurant.name} via GiftBite! Download the app to redeem it: https://giftbite.app/gift/${giftId}`;
      req.log.info({ recipientPhone, smsBody }, "Gift SMS would be sent");
    }

    const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    res.status(201).json({ gift: formatGift(gift, restaurant.name, restaurant.address) });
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

    res.json({ gift: formatGift(gift, restaurant?.name, restaurant?.address) });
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

    res.json({
      success: true,
      message: "Gift redeemed successfully!",
      gift: formatGift(updated, restaurant?.name, restaurant?.address),
    });
  } catch (err) {
    req.log.error({ err }, "Redeem gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
