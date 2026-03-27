import { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable } from "@workspace/db/schema";
import { eq, or, and, gte } from "drizzle-orm";

const router = Router();

function formatGift(g: typeof giftsTable.$inferSelect, restaurantName?: string) {
  return {
    id: g.id,
    senderId: g.senderId,
    recipientPhone: g.recipientPhone,
    restaurantId: g.restaurantId,
    restaurantName: restaurantName || g.restaurantId,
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

router.get("/merchant/dashboard", async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const allGifts = await db.select().from(giftsTable);
    const pendingGifts = allGifts.filter((g) => g.status === "paid").length;
    const redeemedToday = allGifts.filter(
      (g) => g.status === "redeemed" && g.redeemedAt && g.redeemedAt >= today
    ).length;
    const totalRevenue = allGifts
      .filter((g) => g.status === "redeemed")
      .reduce((sum, g) => sum + Number(g.subtotal), 0);

    const recentRedemptions = allGifts
      .filter((g) => g.status === "redeemed" && g.redeemedAt)
      .sort((a, b) => (b.redeemedAt?.getTime() || 0) - (a.redeemedAt?.getTime() || 0))
      .slice(0, 10)
      .map((g) => ({
        id: g.id,
        items: (g.items as any[]).map((i: any) => i.name),
        amount: Number(g.subtotal),
        redeemedAt: g.redeemedAt?.toISOString(),
      }));

    res.json({
      dashboard: {
        pendingGifts,
        redeemedToday,
        totalRevenue,
        recentRedemptions,
      },
    });
  } catch (err) {
    req.log.error({ err }, "Merchant dashboard error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/merchant/gifts", async (req, res) => {
  try {
    const { restaurantId, status } = req.query as { restaurantId: string; status?: string };

    if (!restaurantId) {
      res.status(400).json({ error: "restaurantId required" });
      return;
    }

    let gifts = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.restaurantId, restaurantId));

    if (status) {
      gifts = gifts.filter((g) => g.status === status);
    }

    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, restaurantId))
      .limit(1);

    res.json({
      gifts: gifts.map((g) => formatGift(g, restaurant?.name)),
      total: gifts.length,
    });
  } catch (err) {
    req.log.error({ err }, "Merchant list gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/merchant/validate-qr", async (req, res) => {
  try {
    const { qrCode, redemptionCode, restaurantId } = req.body;

    if (!restaurantId) {
      res.status(400).json({ valid: false, message: "Restaurant ID required" });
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
      res.json({ valid: false, message: "Gift not found" });
      return;
    }

    if (gift.restaurantId !== restaurantId) {
      const [correct] = await db.select().from(restaurantsTable).where(eq(restaurantsTable.id, gift.restaurantId)).limit(1);
      res.json({
        valid: false,
        message: `This gift is valid at ${correct?.name || "a different restaurant"}`,
        wrongRestaurant: true,
        gift: formatGift(gift),
      });
      return;
    }

    if (gift.status === "redeemed") {
      res.json({
        valid: false,
        message: "This gift has already been redeemed",
        alreadyRedeemed: true,
        gift: formatGift(gift),
      });
      return;
    }

    if (gift.expirationDate && gift.expirationDate < new Date()) {
      await db.update(giftsTable).set({ status: "expired" }).where(eq(giftsTable.id, gift.id));
      res.json({
        valid: false,
        message: "This gift has expired",
        expired: true,
        gift: formatGift(gift),
      });
      return;
    }

    // Mark as redeemed
    await db.update(giftsTable).set({
      status: "redeemed",
      redeemedAt: new Date(),
      redemptionMethod: qrCode ? "QR" : "manual",
    }).where(eq(giftsTable.id, gift.id));

    const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, gift.id)).limit(1);
    const [restaurant] = await db.select().from(restaurantsTable).where(eq(restaurantsTable.id, gift.restaurantId)).limit(1);

    res.json({
      valid: true,
      message: "Gift validated and redeemed successfully!",
      gift: formatGift(updated, restaurant?.name),
    });
  } catch (err) {
    req.log.error({ err }, "Merchant validate QR error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
