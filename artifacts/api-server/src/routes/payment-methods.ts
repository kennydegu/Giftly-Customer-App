import { Router } from "express";
import { db } from "@workspace/db";
import { paymentMethodsTable, usersTable } from "@workspace/db/schema";
import { and, eq, desc } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../lib/auth";
import {
  isStripeConfigured,
  getOrCreateStripeCustomer,
  createSetupIntent,
  createEphemeralKey,
  retrieveSetupIntent,
  retrievePaymentMethod,
  attachPaymentMethod,
  detachPaymentMethod,
} from "../lib/stripe";

const router = Router();

type UserRow = typeof usersTable.$inferSelect;
type PMRow = typeof paymentMethodsTable.$inferSelect;

function getReqUser(req: import("express").Request): UserRow {
  return (req as unknown as { user: UserRow }).user;
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function serialize(pm: PMRow) {
  return {
    id: pm.id,
    brand: pm.brand,
    last4: pm.last4,
    expMonth: pm.expMonth,
    expYear: pm.expYear,
    expiry: `${String(pm.expMonth).padStart(2, "0")}/${String(pm.expYear).slice(-2)}`,
    name: pm.name,
    isDefault: pm.isDefault,
  };
}

async function listForUser(userId: string) {
  const rows = await db
    .select()
    .from(paymentMethodsTable)
    .where(eq(paymentMethodsTable.userId, userId))
    .orderBy(desc(paymentMethodsTable.isDefault), desc(paymentMethodsTable.createdAt));
  return rows.map(serialize);
}

function detectMockBrand(digits: string): string {
  if (/^4/.test(digits)) return "visa";
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(digits)) return "mastercard";
  if (/^3[47]/.test(digits)) return "amex";
  if (/^(6011|65|64[4-9]|622)/.test(digits)) return "discover";
  return "unknown";
}

router.get("/me/payment-methods", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  try {
    const cards = await listForUser(user.id);
    res.json({ paymentMethods: cards, stripeConfigured: isStripeConfigured() });
  } catch (err) {
    req.log.error({ err }, "list payment methods error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// Create a Stripe SetupIntent so the client can collect card details via
// Stripe Elements / PaymentSheet without sending PAN to our server.
router.post("/me/payment-methods/setup-intent", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  try {
    if (!isStripeConfigured()) {
      res.status(400).json({ error: "Stripe is not configured on this server" });
      return;
    }
    const customerId = await getOrCreateStripeCustomer({
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
      stripeCustomerId: user.stripeCustomerId,
    });
    const [intent, ephemeralKey] = await Promise.all([
      createSetupIntent(customerId),
      createEphemeralKey(customerId),
    ]);
    res.json({
      clientSecret: intent.client_secret,
      setupIntentId: intent.id,
      customerId,
      ephemeralKey: ephemeralKey.secret,
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
    });
  } catch (err: any) {
    req.log.error({ err }, "create setup intent error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

const attachSchema = z.object({
  setupIntentId: z.string().min(1),
  isDefault: z.boolean().optional(),
});

const mockCardSchema = z.object({
  number: z.string().min(12),
  expiry: z.string().regex(/^\d{2}\/\d{2}$/),
  name: z.string().min(1),
  isDefault: z.boolean().optional(),
});

// POST /me/payment-methods
//
// Two modes:
// 1) Real Stripe: the client confirmed a SetupIntent and now sends us the
//    resulting paymentMethodId. We attach it to the customer and store the
//    PM id (never the PAN).
// 2) Mock (no STRIPE_SECRET_KEY): the client may send raw test card details
//    so the demo flow keeps working. We store a `pm_mock_*` id and just the
//    brand/last4/expiry — never the full number.
router.post("/me/payment-methods", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  try {
    const customerId = await getOrCreateStripeCustomer({
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
      stripeCustomerId: user.stripeCustomerId,
    });

    let stripePmId: string;
    let brand: string;
    let last4: string;
    let expMonth: number;
    let expYear: number;
    let name: string | null;
    let isDefaultReq: boolean;

    const tokenized = attachSchema.safeParse(req.body);
    if (tokenized.success) {
      if (!isStripeConfigured()) {
        res.status(400).json({ error: "Stripe is not configured on this server" });
        return;
      }
      // Verify the SetupIntent server-side: it must have succeeded, belong to
      // this user's Stripe customer, and reference a real payment method.
      // This prevents an attacker from attaching an arbitrary PM id they
      // happen to know to someone else's account.
      const si = await retrieveSetupIntent(tokenized.data.setupIntentId);
      if (si.status !== "succeeded") {
        res.status(400).json({ error: `SetupIntent not completed (status: ${si.status})` });
        return;
      }
      if (si.customer !== customerId) {
        req.log.warn(
          { userId: user.id, customerId, intentCustomer: si.customer, setupIntentId: si.id },
          "SetupIntent customer mismatch",
        );
        res.status(403).json({ error: "SetupIntent does not belong to this user" });
        return;
      }
      if (!si.payment_method) {
        res.status(400).json({ error: "SetupIntent has no payment method attached" });
        return;
      }
      const pm = await retrievePaymentMethod(si.payment_method);
      // Attach is a no-op if Stripe already attached it during the SetupIntent
      // confirmation; calling it explicitly is safe and idempotent.
      await attachPaymentMethod(pm.id, customerId);
      stripePmId = pm.id;
      brand = pm.card.brand;
      last4 = pm.card.last4;
      expMonth = pm.card.exp_month;
      expYear = pm.card.exp_year;
      name = pm.billing_details?.name ?? null;
      isDefaultReq = !!tokenized.data.isDefault;
    } else {
      const mock = mockCardSchema.safeParse(req.body);
      if (!mock.success) {
        res.status(400).json({ error: "Invalid input", details: mock.error.issues });
        return;
      }
      if (isStripeConfigured()) {
        // Refuse raw PAN when Stripe is configured — use SetupIntent instead.
        res.status(400).json({
          error: "Send a tokenized paymentMethodId. Raw card numbers are not accepted when Stripe is configured.",
        });
        return;
      }
      const digits = mock.data.number.replace(/\D/g, "");
      brand = detectMockBrand(digits);
      last4 = digits.slice(-4);
      const [mm, yy] = mock.data.expiry.split("/");
      expMonth = Number(mm);
      expYear = 2000 + Number(yy);
      name = mock.data.name.trim();
      isDefaultReq = !!mock.data.isDefault;
      stripePmId = generateId("pm_mock");
    }

    const existing = await db
      .select()
      .from(paymentMethodsTable)
      .where(eq(paymentMethodsTable.userId, user.id));

    const id = generateId("pmrow");
    const shouldDefault = isDefaultReq || existing.length === 0;

    if (shouldDefault && existing.length > 0) {
      await db
        .update(paymentMethodsTable)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(eq(paymentMethodsTable.userId, user.id));
    }

    await db.insert(paymentMethodsTable).values({
      id,
      userId: user.id,
      stripePaymentMethodId: stripePmId,
      brand,
      last4,
      expMonth,
      expYear,
      name,
      isDefault: shouldDefault,
    });

    const cards = await listForUser(user.id);
    res.status(201).json({ paymentMethod: cards.find((c) => c.id === id), paymentMethods: cards });
  } catch (err: any) {
    req.log.error({ err }, "add payment method error");
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

router.patch("/me/payment-methods/:id/default", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  try {
    const [target] = await db
      .select()
      .from(paymentMethodsTable)
      .where(and(eq(paymentMethodsTable.id, id), eq(paymentMethodsTable.userId, user.id)))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: "Payment method not found" });
      return;
    }
    await db
      .update(paymentMethodsTable)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(eq(paymentMethodsTable.userId, user.id));
    await db
      .update(paymentMethodsTable)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(eq(paymentMethodsTable.id, id));
    const cards = await listForUser(user.id);
    res.json({ paymentMethods: cards });
  } catch (err) {
    req.log.error({ err }, "set default payment method error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/me/payment-methods/:id", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  try {
    const [target] = await db
      .select()
      .from(paymentMethodsTable)
      .where(and(eq(paymentMethodsTable.id, id), eq(paymentMethodsTable.userId, user.id)))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: "Payment method not found" });
      return;
    }
    if (isStripeConfigured() && !target.stripePaymentMethodId.startsWith("pm_mock_")) {
      await detachPaymentMethod(target.stripePaymentMethodId);
    }
    await db.delete(paymentMethodsTable).where(eq(paymentMethodsTable.id, id));

    if (target.isDefault) {
      const remaining = await db
        .select()
        .from(paymentMethodsTable)
        .where(eq(paymentMethodsTable.userId, user.id))
        .orderBy(desc(paymentMethodsTable.createdAt))
        .limit(1);
      if (remaining[0]) {
        await db
          .update(paymentMethodsTable)
          .set({ isDefault: true, updatedAt: new Date() })
          .where(eq(paymentMethodsTable.id, remaining[0].id));
      }
    }

    const cards = await listForUser(user.id);
    res.json({ paymentMethods: cards });
  } catch (err) {
    req.log.error({ err }, "delete payment method error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
