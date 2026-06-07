import { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable, usersTable } from "@workspace/db/schema";
import { eq, or, and, ne, inArray } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { strictLimiter } from "../lib/rate-limit";

const router = Router();

// Merchant endpoints authenticate as a logged-in user (requireAuth) and are
// scoped to the restaurant(s) that user manages — a restaurant is "managed" by
// the user whose phone or email matches its merchantPhone/merchantEmail. This
// is a lightweight merchant-identity model (full per-merchant accounts are a
// later step); crucially it both powers the in-app merchant screen and prevents
// one merchant from seeing another restaurant's gifts/revenue.
async function getMerchantRestaurantIds(user: {
  phone: string;
  email: string | null;
}): Promise<string[]> {
  const conds = [eq(restaurantsTable.merchantPhone, user.phone)];
  if (user.email) conds.push(eq(restaurantsTable.merchantEmail, user.email));
  const rows = await db
    .select({ id: restaurantsTable.id })
    .from(restaurantsTable)
    .where(or(...conds));
  return rows.map((r) => r.id);
}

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

router.get("/merchant/dashboard", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as typeof usersTable.$inferSelect;
    const restaurantIds = await getMerchantRestaurantIds(user);
    if (restaurantIds.length === 0) {
      res.status(403).json({ error: "Not a merchant account" });
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Only this merchant's restaurants — never the whole table.
    const allGifts = await db
      .select()
      .from(giftsTable)
      .where(inArray(giftsTable.restaurantId, restaurantIds));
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

router.get("/merchant/gifts", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as typeof usersTable.$inferSelect;
    const restaurantIds = await getMerchantRestaurantIds(user);
    if (restaurantIds.length === 0) {
      res.status(403).json({ error: "Not a merchant account" });
      return;
    }

    const { restaurantId, status } = req.query as { restaurantId?: string; status?: string };

    // If a specific restaurant is requested it must be one the merchant manages;
    // otherwise list across all of their restaurants.
    let scopeIds = restaurantIds;
    if (restaurantId) {
      if (!restaurantIds.includes(restaurantId)) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      scopeIds = [restaurantId];
    }

    let gifts = await db
      .select()
      .from(giftsTable)
      .where(inArray(giftsTable.restaurantId, scopeIds));

    if (status) {
      gifts = gifts.filter((g) => g.status === status);
    }

    const restaurants = await db
      .select({ id: restaurantsTable.id, name: restaurantsTable.name })
      .from(restaurantsTable)
      .where(inArray(restaurantsTable.id, scopeIds));
    const nameById = new Map(restaurants.map((r) => [r.id, r.name]));

    res.json({
      gifts: gifts.map((g) => formatGift(g, nameById.get(g.restaurantId))),
      total: gifts.length,
    });
  } catch (err) {
    req.log.error({ err }, "Merchant list gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/merchant/validate-qr", strictLimiter, requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as typeof usersTable.$inferSelect;
    const restaurantIds = await getMerchantRestaurantIds(user);
    if (restaurantIds.length === 0) {
      res.status(403).json({ valid: false, message: "Not a merchant account" });
      return;
    }

    const { qrCode, redemptionCode } = req.body;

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

    // The gift must belong to one of the merchant's restaurants.
    if (!restaurantIds.includes(gift.restaurantId)) {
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

    // Atomically flip to redeemed only if it isn't already. Doing the guard in
    // the WHERE clause (instead of the earlier read) closes the race where two
    // concurrent scans of the same code could both pass the status check and
    // redeem the gift twice. `returning()` tells us whether we won the race.
    const [updated] = await db
      .update(giftsTable)
      .set({
        status: "redeemed",
        redeemedAt: new Date(),
        redeemedBy: user.id,
        redemptionMethod: qrCode ? "QR" : "manual",
      })
      .where(and(eq(giftsTable.id, gift.id), ne(giftsTable.status, "redeemed")))
      .returning();

    if (!updated) {
      // Lost the race — another redemption landed first.
      res.json({
        valid: false,
        message: "This gift has already been redeemed",
        alreadyRedeemed: true,
        gift: formatGift(gift),
      });
      return;
    }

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
