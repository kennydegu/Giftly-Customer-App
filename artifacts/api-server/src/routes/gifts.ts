import { Router } from "express";
import { db } from "@workspace/db";
import { giftsTable, restaurantsTable, menuItemsTable, usersTable } from "@workspace/db/schema";
import { eq, or, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { authTokensTable } from "@workspace/db/schema";
import crypto from "crypto";
import { Readable } from "stream";
import {
  sendPushToUserIfAllowed,
  sendPushToPhoneIfAllowed,
  sendSmsToPhoneIfAllowed,
} from "../lib/notification-prefs";
import { isStripeConfigured, refundPaymentIntent } from "../lib/stripe";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";

const objectStorage = new ObjectStorageService();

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
    scheduledFor: g.scheduledFor?.toISOString(),
    expirationDate: g.expirationDate?.toISOString(),
    redeemedAt: g.redeemedAt?.toISOString(),
    thankYouText: g.thankYouText ?? undefined,
    thankYouMediaUrl: g.thankYouMediaUrl ?? undefined,
    thankYouMediaType: (g.thankYouMediaType as "photo" | "video" | null) ?? undefined,
    thankYouSentAt: g.thankYouSentAt?.toISOString(),
    coverArtTheme: g.coverArtTheme ?? undefined,
    voiceMemoUrl: g.voiceMemoUrl ?? undefined,
    voiceMemoSeconds: g.voiceMemoSeconds ?? undefined,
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
      recipientPhone, recipientName, restaurantId, items, message, occasion,
      // Birthday-scheduled delivery: ISO date string for the future delivery date.
      // When provided, the gift is charged immediately but held in `scheduled` status
      // until a daily worker fires notifications on/after this date.
      scheduledFor,
      // Tab-cover fields
      giftType, checkNumber, tabItems, tabSubtotal,
      // Gift wrapping fields. coverArtTheme is a theme id from the mobile
      // COVER_ART_THEMES config; voiceMemoUrl is an objectPath (or raw GCS
      // URL) returned from POST /gifts/voice-upload + voiceMemoSeconds is
      // the memo length, capped at 30s.
      coverArtTheme, voiceMemoUrl, voiceMemoSeconds,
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

    // Validate optional birthday-scheduled delivery date. Must be a future date
    // (today or later); past dates fall through to immediate delivery.
    let scheduledForDate: Date | null = null;
    if (scheduledFor) {
      const parsed = new Date(scheduledFor);
      if (!Number.isNaN(parsed.getTime())) {
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        if (parsed.getTime() >= startOfToday.getTime()) {
          scheduledForDate = parsed;
        }
      }
    }

    // Expiration counts from the delivery date — 90 days from when the gift
    // is actually surfaced to the recipient — so birthday gifts aren't eaten
    // by the clock while they wait to be delivered.
    const expirationBase = scheduledForDate ?? new Date();
    const expirationDate = new Date(expirationBase.getTime() + 90 * 24 * 60 * 60 * 1000);

    // Gifts always start in `pending` (or `scheduled` for birthday delivery).
    // The only way to flip a gift to `paid` is through POST /payments/gift/:id,
    // which verifies a real Stripe PaymentIntent or charges a saved card
    // server-side. We deliberately do NOT trust any client-supplied
    // paymentIntentId here — accepting it would let a client mark a gift
    // `paid` (and trigger the recipient SMS) without ever being charged.
    const initialStatus = scheduledForDate ? "scheduled" : "pending";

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
      stripePaymentIntentId: null,
      scheduledFor: scheduledForDate,
      expirationDate,
      giftType: isTab ? "tab" : "menu",
      checkNumber: isTab ? (checkNumber || undefined) : undefined,
      coverArtTheme: typeof coverArtTheme === "string" && coverArtTheme.length > 0
        ? coverArtTheme.slice(0, 64)
        : null,
      voiceMemoUrl: typeof voiceMemoUrl === "string" && voiceMemoUrl.length > 0
        ? (() => {
            try {
              return objectStorage.normalizeObjectEntityPath(voiceMemoUrl);
            } catch {
              return voiceMemoUrl;
            }
          })()
        : null,
      voiceMemoSeconds:
        typeof voiceMemoSeconds === "number" && Number.isFinite(voiceMemoSeconds)
          ? Math.max(1, Math.min(30, Math.round(voiceMemoSeconds)))
          : null,
    });

    // Send the recipient SMS now — UNLESS the gift is scheduled for a future
    // delivery date. Scheduled gifts are silent until the daily birthday-
    // delivery worker fires the SMS/push on the delivery date.
    if (initialStatus !== "scheduled") {
      const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
      const giftLink = `https://giftly.app/gift/${giftId}`;
      const senderName = user.name || "Someone";
      const what = isTab
        ? `is covering your tab at ${restaurant.name}`
        : `sent you a gift at ${restaurant.name}`;
      const smsBody = `${senderName} ${what} on Giftly! Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;
      void sendSmsToPhoneIfAllowed(
        recipientPhone,
        "sms_orderConfirmations",
        smsBody,
        req.log,
      ).catch((err) => {
        req.log.error({ err, recipientPhone }, "Gift SMS send threw");
      });
    }

    const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId)).limit(1);

    // Fire-and-forget push notifications when the gift is created already paid.
    if (initialStatus === "paid") {
      const recipientLabel: string = recipientName || "your recipient";
      void (async () => {
        try {
          await sendPushToUserIfAllowed(user.id, "push_orderStatus", {
            title: "Gift sent! 🎁",
            body: `Your gift is on its way to ${recipientLabel}. They're going to love it.`,
            data: { type: "gift_sent", giftId },
          });
          await sendPushToPhoneIfAllowed(recipientPhone, "push_giftReceived", {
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

/**
 * Cancel a scheduled (birthday-delivery) gift before its delivery date.
 *
 * The sender — and only the sender — may cancel. Only gifts in `scheduled`
 * status can be cancelled; once the worker has flipped a gift to `paid`
 * (i.e. notifications already fired) it's too late to pull back.
 *
 * Race-safety: we atomically transition `scheduled` → `refunded` BEFORE
 * issuing the Stripe refund. The birthday-delivery worker only picks up
 * rows still in `scheduled`, so a cancel that wins the CAS guarantees the
 * worker won't deliver. If the Stripe refund subsequently fails we revert
 * the row back to `scheduled` and surface the error so the user can retry.
 */
router.post("/gifts/:id/cancel", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const giftId = req.params.id;

    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, giftId))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    if (gift.senderId !== user.id) {
      res.status(403).json({ error: "Only the sender can cancel this gift" });
      return;
    }

    if (gift.status === "refunded") {
      // Idempotent: re-cancelling a cancelled gift just echoes the current
      // state instead of erroring, so the mobile client can retry safely.
      const [restaurant] = await db
        .select()
        .from(restaurantsTable)
        .where(eq(restaurantsTable.id, gift.restaurantId))
        .limit(1);
      res.json({
        success: true,
        alreadyCancelled: true,
        gift: formatGift(gift, restaurant?.name, restaurant?.address, user),
      });
      return;
    }

    if (gift.status !== "scheduled") {
      res.status(400).json({
        error: "Only scheduled gifts can be cancelled",
        status: gift.status,
      });
      return;
    }

    // Atomic CAS: only the request that flips `scheduled` → `refunded` wins.
    // Concurrent worker runs filter on `status='scheduled'` so this is enough
    // to guarantee the worker won't double-deliver after a successful cancel.
    const claimed = await db
      .update(giftsTable)
      .set({ status: "refunded", updatedAt: new Date() })
      .where(and(eq(giftsTable.id, giftId), eq(giftsTable.status, "scheduled")))
      .returning({ id: giftsTable.id });

    if (claimed.length === 0) {
      res.status(409).json({ error: "Gift is no longer cancellable" });
      return;
    }

    // Issue the Stripe refund. Skip for mock intents (demo mode) and for
    // gifts that somehow don't have a payment intent recorded.
    const pi = gift.stripePaymentIntentId;
    const isMockIntent = !pi || pi.startsWith("pi_mock_");

    if (pi && !isMockIntent && isStripeConfigured()) {
      try {
        await refundPaymentIntent({
          paymentIntentId: pi,
          reason: "requested_by_customer",
          metadata: { giftId, userId: user.id },
          // Stable key per gift so retries don't double-refund.
          idempotencyKey: `refund-gift-${giftId}`,
        });
      } catch (err: any) {
        // Refund failed — roll the gift back so the sender can retry and
        // the worker can still deliver if they choose not to cancel.
        await db
          .update(giftsTable)
          .set({ status: "scheduled", updatedAt: new Date() })
          .where(and(eq(giftsTable.id, giftId), eq(giftsTable.status, "refunded")));
        req.log.error({ err: err?.stripe || err, giftId }, "Stripe refund failed");
        res.status(502).json({ error: err.message || "Refund failed" });
        return;
      }
    }

    const [updated] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, giftId))
      .limit(1);
    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, updated.restaurantId))
      .limit(1);

    // Notify the sender that their cancellation went through.
    void sendPushToUserIfAllowed(user.id, "push_orderStatus", {
      title: "Scheduled gift cancelled",
      body: "We've cancelled your scheduled gift and refunded your payment.",
      data: { type: "gift_cancelled", giftId },
    }).catch((e) => {
      req.log.warn({ e }, "post-cancel push notification failed");
    });

    res.json({
      success: true,
      refunded: !isMockIntent,
      gift: formatGift(updated, restaurant?.name, restaurant?.address, user),
    });
  } catch (err) {
    req.log.error({ err }, "Cancel gift error");
    res.status(500).json({ error: "Internal server error" });
  }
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
          await sendPushToUserIfAllowed(updated.senderId!, "push_orderStatus", {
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

/**
 * Thank-you / reaction loop. Once a gift is redeemed, the recipient can send
 * a one-tap thank-you (text, photo, or short video) back to the sender.
 *
 * Flow:
 *   1) For media: POST /gifts/:id/thank-you/upload returns a presigned PUT URL
 *      and the objectPath to persist. The mobile client uploads the file
 *      directly to GCS, then calls confirm.
 *   2) POST /gifts/:id/thank-you persists the final text or media URL on the
 *      gift row and pushes a notification to the original sender.
 *   3) GET  /gifts/:id/thank-you/media streams the stored object back to
 *      either the sender or the recipient.
 */

// Inline auth that also accepts ?token=... in the query string. The mobile
// VideoView / Image / Audio components stream these URLs directly and can't
// attach an Authorization header, so they use the query-string fallback.
// Defined above its first use so it does not rely on hoisting.
async function requireAuthAllowQueryToken(
  req: any,
  res: any,
  next: () => void,
) {
  const header = req.headers.authorization as string | undefined;
  let token: string | null = null;
  if (header && header.startsWith("Bearer ")) token = header.slice(7);
  else if (typeof req.query.token === "string") token = req.query.token;
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const [authToken] = await db
      .select()
      .from(authTokensTable)
      .where(eq(authTokensTable.token, token))
      .limit(1);
    if (!authToken || authToken.expiresAt < new Date()) {
      res.status(401).json({ error: "Token expired or invalid" });
      return;
    }
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, authToken.userId))
      .limit(1);
    if (!user) {
      res.status(401).json({ error: "User not found" });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    req.log.error({ err }, "auth-with-query-token error");
    res.status(500).json({ error: "Internal server error" });
  }
}

/**
 * Voice memo upload endpoint. Returns a presigned PUT URL the mobile client
 * uses to upload a recorded audio clip (m4a/aac) directly to GCS, plus the
 * objectPath the client should send back as `voiceMemoUrl` on POST /gifts.
 *
 * The actual audio is streamed back to recipients via
 * GET /gifts/:id/voice-memo (auth-protected, sender-or-recipient only).
 */
router.post("/gifts/voice-upload", requireAuth, async (_req, res) => {
  try {
    const uploadURL = await objectStorage.getObjectEntityUploadURL();
    const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
    res.json({ uploadURL, objectPath });
  } catch (err) {
    (_req as any).log?.error({ err }, "Voice memo upload URL error");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

router.get("/gifts/:id/voice-memo", requireAuthAllowQueryToken, async (req, res) => {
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
    const isParty =
      gift.senderId === user.id ||
      gift.recipientPhone === user.phone ||
      gift.recipientId === user.id;
    if (!isParty) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (!gift.voiceMemoUrl) {
      res.status(404).json({ error: "No voice memo" });
      return;
    }
    const file = await objectStorage.getObjectEntityFile(gift.voiceMemoUrl);
    const response = await objectStorage.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err }, "Voice memo serve error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/gifts/:id/thank-you/upload", requireAuth, async (req, res) => {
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
    const isRecipient = gift.recipientPhone === user.phone || gift.recipientId === user.id;
    if (!isRecipient) {
      res.status(403).json({ error: "Only the recipient can send a thank-you" });
      return;
    }
    if (gift.status !== "redeemed") {
      res.status(400).json({ error: "Gift must be redeemed before sending a thank-you" });
      return;
    }

    const uploadURL = await objectStorage.getObjectEntityUploadURL();
    const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
    res.json({ uploadURL, objectPath });
  } catch (err) {
    req.log.error({ err }, "Thank-you upload URL error");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

router.post("/gifts/:id/thank-you", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const { text, mediaUrl, mediaType } = req.body as {
      text?: string;
      mediaUrl?: string;
      mediaType?: "photo" | "video";
    };

    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, req.params.id))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }
    const isRecipient = gift.recipientPhone === user.phone || gift.recipientId === user.id;
    if (!isRecipient) {
      res.status(403).json({ error: "Only the recipient can send a thank-you" });
      return;
    }
    if (gift.status !== "redeemed") {
      res.status(400).json({ error: "Gift must be redeemed before sending a thank-you" });
      return;
    }
    if (gift.thankYouSentAt) {
      res.status(400).json({ error: "Thank-you already sent" });
      return;
    }

    // Validate input. Either text OR (mediaUrl + mediaType) is required.
    const trimmedText = typeof text === "string" ? text.trim().slice(0, 500) : "";
    const hasText = trimmedText.length > 0;
    const hasMedia =
      typeof mediaUrl === "string" &&
      mediaUrl.length > 0 &&
      (mediaType === "photo" || mediaType === "video");
    if (!hasText && !hasMedia) {
      res.status(400).json({ error: "Provide text or media" });
      return;
    }

    // Normalize the media URL — accept either an objectPath (/objects/...) or a
    // raw GCS URL returned from the presigned upload.
    let storedMediaUrl: string | null = null;
    if (hasMedia) {
      try {
        storedMediaUrl = objectStorage.normalizeObjectEntityPath(mediaUrl!);
      } catch {
        storedMediaUrl = mediaUrl!;
      }
    }

    const now = new Date();
    await db
      .update(giftsTable)
      .set({
        thankYouText: hasText ? trimmedText : null,
        thankYouMediaUrl: storedMediaUrl,
        thankYouMediaType: hasMedia ? mediaType! : null,
        thankYouSentAt: now,
        updatedAt: now,
      })
      .where(eq(giftsTable.id, gift.id));

    // Push to the original sender. Best-effort, never blocks.
    if (gift.senderId) {
      const recipientName = user.name || "Your recipient";
      const preview = hasText
        ? `"${trimmedText.slice(0, 60)}${trimmedText.length > 60 ? "…" : ""}"`
        : hasMedia && mediaType === "video"
          ? "sent you a video 🎥"
          : "sent you a photo 📸";
      void sendPushToUserIfAllowed(gift.senderId, "push_orderStatus", {
        title: `${recipientName} sent you a thank-you! 💌`,
        body: preview,
        data: { type: "thank_you_received", giftId: gift.id },
      }).catch((e) => req.log.warn({ e }, "thank-you push failed"));
    }

    const [updated] = await db.select().from(giftsTable).where(eq(giftsTable.id, gift.id)).limit(1);
    const [restaurant] = await db.select().from(restaurantsTable).where(eq(restaurantsTable.id, updated.restaurantId)).limit(1);
    const sender = updated.senderId
      ? (await db.select().from(usersTable).where(eq(usersTable.id, updated.senderId)).limit(1))[0]
      : undefined;
    res.json({ gift: formatGift(updated, restaurant?.name, restaurant?.address, sender) });
  } catch (err) {
    req.log.error({ err }, "Send thank-you error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/gifts/:id/thank-you/media", requireAuthAllowQueryToken, async (req, res) => {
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
    const isParty =
      gift.senderId === user.id ||
      gift.recipientPhone === user.phone ||
      gift.recipientId === user.id;
    if (!isParty) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (!gift.thankYouMediaUrl) {
      res.status(404).json({ error: "No thank-you media" });
      return;
    }

    const file = await objectStorage.getObjectEntityFile(gift.thankYouMediaUrl);
    const response = await objectStorage.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err }, "Thank-you media serve error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
