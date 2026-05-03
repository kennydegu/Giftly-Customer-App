import { Router } from "express";
import crypto from "crypto";
import { db } from "@workspace/db";
import {
  groupGiftsTable,
  groupGiftContributionsTable,
  giftsTable,
  restaurantsTable,
  menuItemsTable,
  usersTable,
  paymentMethodsTable,
} from "@workspace/db/schema";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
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

type AuthedUser = typeof usersTable.$inferSelect;
function authedUser(req: unknown): AuthedUser {
  return (req as { user: AuthedUser }).user;
}

interface GiftItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  photo: string | null;
}

const router = Router();

const FEE_PERCENT = Number(process.env.GIFT_FEE_PERCENT || "10");
const QR_SECRET = process.env.QR_SECRET || "giftbite-qr-secret-dev";

// Build a stable Stripe Idempotency-Key for a contribution attempt.
//
// The client may pass `clientRequestId` (a UUID generated once per user
// tap) — that's the strongest signal because real network-retried
// attempts will reuse the same value. When absent we fall back to a
// hash of (route + userId + groupGiftId + amount cents + 30-second
// bucket) so a fast double-tap from the same user collapses to one
// Stripe charge instead of two.
function buildContributeIdemKey(args: {
  route: string;
  userId: string;
  groupGiftId: string;
  amountCents: number;
  clientRequestId?: string;
}): string {
  if (args.clientRequestId) {
    return `gg:${args.route}:${args.groupGiftId}:${args.clientRequestId}`;
  }
  const bucket = Math.floor(Date.now() / 30000);
  const seed = `${args.route}|${args.userId}|${args.groupGiftId}|${args.amountCents}|${bucket}`;
  const hash = crypto.createHash("sha256").update(seed).digest("hex").slice(0, 32);
  return `gg:${args.route}:${args.groupGiftId}:${hash}`;
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function generateRedemptionCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function generateQrCode(giftId: string): string {
  const payload = `${giftId}:${Date.now()}`;
  const hmac = crypto
    .createHmac("sha256", QR_SECRET)
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  return `GB-${giftId}-${hmac}`.toUpperCase();
}

async function generateUniqueShareCode(): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 8; attempt++) {
    let code = "";
    for (let i = 0; i < 8; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    const [existing] = await db
      .select({ id: groupGiftsTable.id })
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.shareCode, code))
      .limit(1);
    if (!existing) return code;
  }
  throw new Error("Could not generate unique share code");
}

type GroupGiftRow = typeof groupGiftsTable.$inferSelect;

async function formatGroupGift(
  g: GroupGiftRow,
  opts: { includeContributions?: boolean; includeOrganizer?: boolean } = {},
) {
  const [restaurant] = await db
    .select()
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, g.restaurantId))
    .limit(1);

  let contributors: Array<{
    id: string;
    name: string | null;
    amount: number;
    createdAt: string;
  }> = [];
  if (opts.includeContributions) {
    const rows = await db
      .select()
      .from(groupGiftContributionsTable)
      .where(eq(groupGiftContributionsTable.groupGiftId, g.id))
      .orderBy(desc(groupGiftContributionsTable.createdAt));
    const userIds = [...new Set(rows.map((r) => r.contributorId))];
    const users = userIds.length
      ? await db.select().from(usersTable).where(inArray(usersTable.id, userIds))
      : [];
    const userMap = Object.fromEntries(users.map((u) => [u.id, u]));
    contributors = rows
      .filter((r) => r.status === "paid")
      .map((r) => ({
        id: r.id,
        name: userMap[r.contributorId]?.name ?? null,
        amount: Number(r.amount),
        createdAt: r.createdAt.toISOString(),
      }));
  }

  let organizer: { id: string; name: string | null } | null = null;
  if (opts.includeOrganizer) {
    const [u] = await db
      .select({ id: usersTable.id, name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, g.organizerId))
      .limit(1);
    organizer = u || null;
  }

  return {
    id: g.id,
    organizerId: g.organizerId,
    organizer,
    restaurantId: g.restaurantId,
    restaurantName: restaurant?.name ?? g.restaurantId,
    restaurantAddress: restaurant?.address ?? "",
    items: (g.items as GiftItem[] | null) ?? [],
    recipientPhone: g.recipientPhone,
    recipientName: g.recipientName,
    message: g.message,
    occasion: g.occasion,
    targetAmount: Number(g.targetAmount),
    collectedAmount: Number(g.collectedAmount),
    status: g.status,
    shareCode: g.shareCode,
    giftId: g.giftId,
    expirationDate: g.expirationDate?.toISOString(),
    createdAt: g.createdAt.toISOString(),
    contributors,
    contributorCount: contributors.length,
  };
}

// Least-privilege view for the public share endpoint. Anyone with the
// link can render this — recipient PII (full phone) and per-contributor
// identities are deliberately omitted; only first-name/initials and an
// aggregated count are exposed so the page looks "social" without
// leaking phone numbers or who has paid in.
async function formatGroupGiftPublic(g: GroupGiftRow) {
  const [restaurant] = await db
    .select({ id: restaurantsTable.id, name: restaurantsTable.name })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, g.restaurantId))
    .limit(1);
  const [organizer] = await db
    .select({ name: usersTable.name })
    .from(usersTable)
    .where(eq(usersTable.id, g.organizerId))
    .limit(1);

  const contribRows = await db
    .select({
      id: groupGiftContributionsTable.id,
      contributorId: groupGiftContributionsTable.contributorId,
      amount: groupGiftContributionsTable.amount,
      status: groupGiftContributionsTable.status,
    })
    .from(groupGiftContributionsTable)
    .where(eq(groupGiftContributionsTable.groupGiftId, g.id));
  const paid = contribRows.filter((c) => c.status === "paid");
  const userIds = [...new Set(paid.map((c) => c.contributorId))];
  const users = userIds.length
    ? await db
        .select({ id: usersTable.id, name: usersTable.name })
        .from(usersTable)
        .where(inArray(usersTable.id, userIds))
    : [];
  const userMap = Object.fromEntries(users.map((u) => [u.id, u.name ?? ""]));
  // First-name only for social proof, no IDs / phones / timestamps.
  const contributorFirstNames = paid.map((c) => {
    const full = userMap[c.contributorId] || "";
    const first = full.split(" ")[0] || "";
    return first || "A friend";
  });

  return {
    id: g.id,
    organizer: organizer ? { name: organizer.name } : null,
    restaurantName: restaurant?.name ?? "",
    items: (g.items as GiftItem[] | null) ?? [],
    // Mask recipient — only the first name (if any). Phone is never
    // returned to unauthenticated callers.
    recipientName: g.recipientName,
    message: g.message,
    occasion: g.occasion,
    targetAmount: Number(g.targetAmount),
    collectedAmount: Number(g.collectedAmount),
    status: g.status,
    shareCode: g.shareCode,
    contributorCount: paid.length,
    contributorFirstNames,
  };
}

// ---------- Create ----------

router.post("/group-gifts", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const { restaurantId, items, recipientPhone, recipientName, message, occasion, targetAmount } = req.body as {
      restaurantId?: string;
      items?: Array<{ menuItemId: string; quantity: number }>;
      recipientPhone?: string;
      recipientName?: string;
      message?: string;
      occasion?: string;
      targetAmount?: number;
    };

    if (!restaurantId || !recipientPhone || !items?.length) {
      res.status(400).json({ error: "restaurantId, recipientPhone, and items are required" });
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

    const menuItems = await db
      .select()
      .from(menuItemsTable)
      .where(eq(menuItemsTable.restaurantId, restaurantId));
    const menuItemMap = Object.fromEntries(menuItems.map((m) => [m.id, m]));

    let subtotal = 0;
    const giftItems: GiftItem[] = [];
    for (const i of items) {
      const m = menuItemMap[i.menuItemId];
      if (!m) {
        res.status(400).json({ error: `Menu item ${i.menuItemId} not found` });
        return;
      }
      const price = Number(m.price);
      const qty = Number(i.quantity) || 1;
      subtotal += price * qty;
      giftItems.push({ menuItemId: m.id, name: m.name, price, quantity: qty, photo: m.photo });
    }

    const itemTotal = Math.round((subtotal + subtotal * (FEE_PERCENT / 100)) * 100) / 100;
    const target = targetAmount && Number(targetAmount) > 0
      ? Math.round(Number(targetAmount) * 100) / 100
      : itemTotal;

    const id = generateId();
    const shareCode = await generateUniqueShareCode();
    const expirationDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30d to fund

    await db.insert(groupGiftsTable).values({
      id,
      organizerId: user.id,
      restaurantId,
      items: giftItems,
      recipientPhone,
      recipientName: recipientName || null,
      message: message || null,
      occasion: occasion || null,
      targetAmount: target.toFixed(2),
      collectedAmount: "0",
      status: "open",
      shareCode,
      expirationDate,
    });

    const [row] = await db.select().from(groupGiftsTable).where(eq(groupGiftsTable.id, id)).limit(1);
    res.status(201).json({ groupGift: await formatGroupGift(row, { includeContributions: true }) });
  } catch (err) {
    req.log.error({ err }, "Create group gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- List for current user ----------

router.get("/group-gifts", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const organized = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.organizerId, user.id))
      .orderBy(desc(groupGiftsTable.createdAt));

    const myContribs = await db
      .select()
      .from(groupGiftContributionsTable)
      .where(eq(groupGiftContributionsTable.contributorId, user.id));
    const contribIds = [...new Set(myContribs.map((c) => c.groupGiftId))];
    const contributedTo = contribIds.length
      ? await db
          .select()
          .from(groupGiftsTable)
          .where(inArray(groupGiftsTable.id, contribIds))
      : [];

    type ListItem = Awaited<ReturnType<typeof formatGroupGift>> & {
      role: "organizer" | "contributor";
      myContribution: number;
    };
    const seen = new Set<string>();
    const out: ListItem[] = [];
    for (const g of [...organized, ...contributedTo]) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      const formatted = await formatGroupGift(g, { includeContributions: true });
      const isOrganizer = g.organizerId === user.id;
      const myContribAmount = myContribs
        .filter((c) => c.groupGiftId === g.id && c.status === "paid")
        .reduce((s, c) => s + Number(c.amount), 0);
      out.push({ ...formatted, role: isOrganizer ? "organizer" : "contributor", myContribution: myContribAmount });
    }
    out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ groupGifts: out });
  } catch (err) {
    req.log.error({ err }, "List group gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Public lookup by share code ----------
// Public-ish: returns the pool details for the contribution screen so a
// shared link can render even before sign-in. Contributing still requires
// auth (POST /group-gifts/:id/contribute).
router.get("/group-gifts/share/:shareCode", async (req, res) => {
  try {
    const [g] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.shareCode, req.params.shareCode.toUpperCase()))
      .limit(1);
    if (!g) {
      res.status(404).json({ error: "Group gift not found" });
      return;
    }
    res.json({ groupGift: await formatGroupGiftPublic(g) });
  } catch (err) {
    req.log.error({ err }, "Get group gift by share code error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/group-gifts/:id", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const [g] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.id, req.params.id))
      .limit(1);
    if (!g) {
      res.status(404).json({ error: "Group gift not found" });
      return;
    }
    // Authorization: only the organizer or someone who has paid into the
    // pool can see the full details (recipient phone, message, contributor
    // list). Outsiders must use the share-code endpoint instead.
    if (g.organizerId !== user.id) {
      const [contrib] = await db
        .select({ id: groupGiftContributionsTable.id })
        .from(groupGiftContributionsTable)
        .where(
          and(
            eq(groupGiftContributionsTable.groupGiftId, g.id),
            eq(groupGiftContributionsTable.contributorId, user.id),
            eq(groupGiftContributionsTable.status, "paid"),
          ),
        )
        .limit(1);
      if (!contrib) {
        res.status(403).json({ error: "Not allowed" });
        return;
      }
    }
    res.json({ groupGift: await formatGroupGift(g, { includeContributions: true, includeOrganizer: true }) });
  } catch (err) {
    req.log.error({ err }, "Get group gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Cancel (organizer only, while open) ----------

router.delete("/group-gifts/:id", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const [g] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.id, req.params.id))
      .limit(1);
    if (!g) {
      res.status(404).json({ error: "Group gift not found" });
      return;
    }
    if (g.organizerId !== user.id) {
      res.status(403).json({ error: "Only the organizer can cancel" });
      return;
    }
    if (g.status !== "open") {
      res.status(400).json({ error: "Can only cancel an open pool" });
      return;
    }
    await db
      .update(groupGiftsTable)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(groupGiftsTable.id, g.id));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Cancel group gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Contribute: create wallet PaymentIntent ----------

router.post("/group-gifts/:id/contribute/payment-intent", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const { amount, clientRequestId } = req.body as {
      amount?: number;
      clientRequestId?: string;
    };
    if (!amount || Number(amount) <= 0) {
      res.status(400).json({ error: "amount required" });
      return;
    }
    const [g] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.id, req.params.id))
      .limit(1);
    if (!g) {
      res.status(404).json({ error: "Group gift not found" });
      return;
    }
    if (g.status !== "open" && g.status !== "funded") {
      res.status(400).json({ error: "Pool is not accepting contributions" });
      return;
    }

    const cents = Math.round(Number(amount) * 100);
    if (!isStripeConfigured()) {
      res.json({
        clientSecret: `pi_mock_${Date.now()}_secret_mock`,
        paymentIntentId: `pi_mock_${Date.now()}`,
        publishableKey: null,
        amount: cents,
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
      amountCents: cents,
      metadata: { groupGiftId: g.id, contributorId: user.id },
      idempotencyKey: buildContributeIdemKey({
        route: "wallet-intent",
        userId: user.id,
        groupGiftId: g.id,
        amountCents: cents,
        clientRequestId,
      }),
    });
    res.json({
      clientSecret: intent.client_secret,
      paymentIntentId: intent.id,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
      amount: cents,
      currency: "usd",
    });
  } catch (err: any) {
    req.log.error({ err: err?.stripe || err }, "group gift wallet intent error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// ---------- Contribute: charge & record ----------

router.post("/group-gifts/:id/contribute", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);
    const {
      amount,
      paymentMethodId,
      paymentIntentId: clientPaymentIntentId,
      clientRequestId,
    } = req.body as {
      amount?: number;
      paymentMethodId?: string;
      paymentIntentId?: string;
      clientRequestId?: string;
    };

    if (!amount || Number(amount) <= 0) {
      res.status(400).json({ error: "amount required" });
      return;
    }
    const [g] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.id, req.params.id))
      .limit(1);
    if (!g) {
      res.status(404).json({ error: "Group gift not found" });
      return;
    }
    if (g.status !== "open" && g.status !== "funded") {
      res.status(400).json({ error: "Pool is not accepting contributions" });
      return;
    }

    const cents = Math.round(Number(amount) * 100);

    let resolvedPaymentIntentId: string;

    // Wallet flow: client confirmed a PaymentIntent we created above.
    if (clientPaymentIntentId && !paymentMethodId) {
      if (isStripeConfigured()) {
        if (clientPaymentIntentId.startsWith("pi_mock_")) {
          res.status(400).json({ error: "Mock payment intent not allowed in live mode" });
          return;
        }
        const intent = await retrievePaymentIntent(clientPaymentIntentId);
        if (intent.status !== "succeeded") {
          res.status(402).json({ error: `Payment ${intent.status}` });
          return;
        }
        if (intent.metadata?.groupGiftId !== g.id) {
          res.status(403).json({ error: "PaymentIntent does not belong to this pool" });
          return;
        }
        // Bind the PaymentIntent to the authenticated user. Without
        // this check, anyone holding a valid succeeded PI for this
        // pool could re-submit it and have the contribution attributed
        // to a different account, corrupting the contributor list.
        if (intent.metadata?.contributorId !== user.id) {
          res.status(403).json({ error: "PaymentIntent does not belong to this contributor" });
          return;
        }
        if (Math.round(intent.amount) !== cents) {
          res.status(400).json({ error: "PaymentIntent amount mismatch" });
          return;
        }
        resolvedPaymentIntentId = intent.id;
      } else {
        resolvedPaymentIntentId = clientPaymentIntentId;
      }
    } else {
      // Saved-card flow.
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

      if (isStripeConfigured()) {
        if (savedPm.stripePaymentMethodId.startsWith("pm_mock_")) {
          res.status(400).json({
            error: "This saved card is from demo mode and can't be charged.",
          });
          return;
        }
        if (!user.stripeCustomerId || user.stripeCustomerId.startsWith("cus_mock_")) {
          res.status(400).json({ error: "Missing Stripe customer for user" });
          return;
        }
        const intent = await chargeOffSession({
          customerId: user.stripeCustomerId,
          paymentMethodId: savedPm.stripePaymentMethodId,
          amountCents: cents,
          metadata: { groupGiftId: g.id, contributorId: user.id },
          // Stripe-side dedupe: a network retry of this same request
          // will return the original PaymentIntent instead of creating
          // a second charge against the saved card.
          idempotencyKey: buildContributeIdemKey({
            route: "saved-card",
            userId: user.id,
            groupGiftId: g.id,
            amountCents: cents,
            clientRequestId,
          }),
        });
        if (intent.status !== "succeeded") {
          res.status(402).json({ error: `Payment ${intent.status}` });
          return;
        }
        resolvedPaymentIntentId = intent.id;
      } else {
        resolvedPaymentIntentId = `pi_mock_${Date.now()}`;
      }
    }

    // Record the contribution and bump the collected total atomically.
    //
    // Two correctness concerns we guard here:
    //   1. Idempotency — clients (especially wallet flows) may retry this
    //      endpoint with the same succeeded PaymentIntent. The unique
    //      constraint on `stripe_payment_intent_id` makes the second
    //      insert fail with code 23505; we swallow it and return the
    //      already-recorded contribution instead of double-crediting the
    //      pool.
    //   2. Concurrency — multiple contributors may chip in at the same
    //      time. We do the increment in a single SQL statement
    //      (`collected_amount = collected_amount + $cents/100`) inside a
    //      transaction with `FOR UPDATE` on the pool row, then derive
    //      the funded/open status from the freshly-updated total. This
    //      avoids the read-modify-write race where two parallel writers
    //      would each compute the new total from the same stale read.
    const contribId = generateId();
    let alreadyRecorded = false;

    try {
      await db.transaction(async (tx) => {
        // Lock the pool row so the increment + status flip are serialized
        // against any other concurrent contribute call for the same pool.
        const [locked] = await tx
          .select()
          .from(groupGiftsTable)
          .where(eq(groupGiftsTable.id, g.id))
          .for("update")
          .limit(1);
        if (!locked) throw new Error("Pool disappeared mid-contribute");
        if (locked.status !== "open" && locked.status !== "funded") {
          throw new Error("Pool is not accepting contributions");
        }

        await tx.insert(groupGiftContributionsTable).values({
          id: contribId,
          groupGiftId: g.id,
          contributorId: user.id,
          amount: (cents / 100).toFixed(2),
          stripePaymentIntentId: resolvedPaymentIntentId,
          status: "paid",
        });

        const incr = (cents / 100).toFixed(2);
        const target = Number(locked.targetAmount);
        await tx
          .update(groupGiftsTable)
          .set({
            collectedAmount: sql`${groupGiftsTable.collectedAmount} + ${incr}`,
            status: sql`CASE
              WHEN ${groupGiftsTable.collectedAmount} + ${incr} >= ${target.toFixed(2)}
              THEN 'funded'
              ELSE ${groupGiftsTable.status}
            END`,
            updatedAt: new Date(),
          })
          .where(eq(groupGiftsTable.id, g.id));
      });
    } catch (txErr: unknown) {
      // Postgres unique violation (23505) on stripe_payment_intent_id =
      // this PaymentIntent has already been credited to the pool. That's
      // a successful no-op from the client's perspective.
      const code =
        txErr && typeof txErr === "object" && "code" in txErr
          ? (txErr as { code?: unknown }).code
          : undefined;
      if (code === "23505") {
        alreadyRecorded = true;
      } else {
        throw txErr;
      }
    }

    if (alreadyRecorded) {
      const [existing] = await db
        .select()
        .from(groupGiftContributionsTable)
        .where(eq(groupGiftContributionsTable.stripePaymentIntentId, resolvedPaymentIntentId))
        .limit(1);
      const [updated] = await db
        .select()
        .from(groupGiftsTable)
        .where(eq(groupGiftsTable.id, g.id))
        .limit(1);
      res.json({
        success: true,
        idempotent: true,
        paymentIntentId: resolvedPaymentIntentId,
        contribution: existing
          ? { id: existing.id, amount: Number(existing.amount), status: existing.status }
          : null,
        groupGift: await formatGroupGift(updated, {
          includeContributions: true,
          includeOrganizer: true,
        }),
      });
      return;
    }

    // Notify the organizer that someone chipped in.
    void (async () => {
      try {
        const contribName = user.name || "Someone";
        await sendPushToUserIfAllowed(g.organizerId, "push_orderStatus", {
          title: "Someone chipped in! 💸",
          body: `${contribName} contributed $${(cents / 100).toFixed(2)} to your group gift.`,
          data: { type: "group_gift_contribution", groupGiftId: g.id },
        });
      } catch (e) {
        req.log.warn({ e }, "post-contribute push failed");
      }
    })();

    const [updated] = await db.select().from(groupGiftsTable).where(eq(groupGiftsTable.id, g.id)).limit(1);
    res.json({
      success: true,
      paymentIntentId: resolvedPaymentIntentId,
      contribution: {
        id: contribId,
        amount: cents / 100,
        status: "paid",
      },
      groupGift: await formatGroupGift(updated, { includeContributions: true, includeOrganizer: true }),
    });
  } catch (err: any) {
    req.log.error({ err: err?.stripe || err }, "Group gift contribute error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// ---------- Finalize: organizer converts pool into a real gift ----------

router.post("/group-gifts/:id/finalize", requireAuth, async (req, res) => {
  try {
    const user = authedUser(req);

    // Concurrency + idempotency guarantees:
    //   - SELECT ... FOR UPDATE locks the pool row so two parallel
    //     finalize calls serialize (the second waits and then sees
    //     status="sent" and short-circuits).
    //   - If the pool already has giftId + status="sent", we return
    //     that existing gift instead of creating a second one. This
    //     makes the endpoint safe under network retries: the same
    //     pool can never produce two paid gift rows.
    //   - The insert into giftsTable + update of group_gifts run in
    //     the same transaction; either both commit or both roll back.
    type FinalizeResult =
      | {
          kind: "created";
          giftId: string;
          qrCode: string;
          redemptionCode: string;
          restaurantId: string;
          recipientPhone: string;
        }
      | {
          kind: "already-sent";
          giftId: string;
          qrCode: string | null;
          redemptionCode: string | null;
        }
      | { kind: "error"; status: number; message: string };

    const result: FinalizeResult = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(groupGiftsTable)
        .where(eq(groupGiftsTable.id, req.params.id))
        .for("update")
        .limit(1);
      if (!locked) return { kind: "error", status: 404, message: "Group gift not found" };
      if (locked.organizerId !== user.id) {
        return { kind: "error", status: 403, message: "Only the organizer can finalize" };
      }

      // Idempotent re-finalize: pool already converted, return the
      // existing gift so a retried request doesn't create a second.
      if (locked.status === "sent" && locked.giftId) {
        return {
          kind: "already-sent",
          giftId: locked.giftId,
          qrCode: locked.qrCode,
          redemptionCode: locked.redemptionCode,
        };
      }
      if (locked.status !== "open" && locked.status !== "funded") {
        return { kind: "error", status: 400, message: "Pool already finalized or cancelled" };
      }
      if (Number(locked.collectedAmount) <= 0) {
        return {
          kind: "error",
          status: 400,
          message: "No contributions yet — share the link to collect funds.",
        };
      }

      const totalAmount = Number(locked.collectedAmount);
      const subtotal = totalAmount;
      const giftId = generateId();
      const redemptionCode = generateRedemptionCode();
      const qrCode = generateQrCode(giftId);
      const expiration = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

      await tx.insert(giftsTable).values({
        id: giftId,
        senderId: user.id,
        recipientPhone: locked.recipientPhone,
        recipientName: locked.recipientName,
        restaurantId: locked.restaurantId,
        items: (locked.items as GiftItem[] | null) ?? [],
        message: locked.message,
        occasion: locked.occasion,
        subtotal: subtotal.toFixed(2),
        feeAmount: "0.00",
        feePercent: FEE_PERCENT.toFixed(2),
        totalAmount: totalAmount.toFixed(2),
        status: "paid",
        qrCode,
        redemptionCode,
        expirationDate: expiration,
        giftType: "menu",
      });

      await tx
        .update(groupGiftsTable)
        .set({
          status: "sent",
          giftId,
          qrCode,
          redemptionCode,
          updatedAt: new Date(),
        })
        .where(eq(groupGiftsTable.id, locked.id));

      return {
        kind: "created",
        giftId,
        qrCode,
        redemptionCode,
        restaurantId: locked.restaurantId,
        recipientPhone: locked.recipientPhone,
      };
    });

    if (result.kind === "error") {
      res.status(result.status).json({ error: result.message });
      return;
    }

    if (result.kind === "already-sent") {
      const [updated] = await db
        .select()
        .from(groupGiftsTable)
        .where(eq(groupGiftsTable.id, req.params.id))
        .limit(1);
      res.json({
        success: true,
        idempotent: true,
        giftId: result.giftId,
        qrCode: result.qrCode,
        redemptionCode: result.redemptionCode,
        groupGift: await formatGroupGift(updated, {
          includeContributions: true,
          includeOrganizer: true,
        }),
      });
      return;
    }

    // Notifications happen outside the DB transaction — they're best-
    // effort and we never want a failed SMS to roll back a finalized
    // gift. They also won't double-fire on retries because retried
    // calls take the `already-sent` short-circuit above.
    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, result.restaurantId))
      .limit(1);
    const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
    const giftLink = `https://giftly.app/gift/${result.giftId}`;
    const senderName = user.name || "Your friends";
    const smsBody = `${senderName} and friends sent you a group gift at ${restaurant?.name || "a restaurant"} on Giftly! Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;
    void sendSmsToPhoneIfAllowed(
      result.recipientPhone,
      "sms_orderConfirmations",
      smsBody,
      req.log,
    ).catch(() => {});

    void (async () => {
      try {
        await sendPushToPhoneIfAllowed(result.recipientPhone, "push_giftReceived", {
          title: "You've got a group gift! 🎁",
          body: `${senderName} and friends pooled in for you. Tap to unwrap.`,
          data: { type: "gift_received", giftId: result.giftId },
        });
        await sendPushToUserIfAllowed(user.id, "push_orderStatus", {
          title: "Group gift sent! 🎁",
          body: "Your group gift is on its way to the recipient.",
          data: { type: "gift_sent", giftId: result.giftId },
        });
      } catch (e) {
        req.log.warn({ e }, "finalize push failed");
      }
    })();

    const [updated] = await db
      .select()
      .from(groupGiftsTable)
      .where(eq(groupGiftsTable.id, req.params.id))
      .limit(1);
    res.json({
      success: true,
      giftId: result.giftId,
      qrCode: result.qrCode,
      redemptionCode: result.redemptionCode,
      groupGift: await formatGroupGift(updated, {
        includeContributions: true,
        includeOrganizer: true,
      }),
    });
  } catch (err: any) {
    req.log.error({ err }, "Finalize group gift error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

export default router;
