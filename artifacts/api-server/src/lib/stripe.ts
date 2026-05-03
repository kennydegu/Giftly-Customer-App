import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";

const STRIPE_API = "https://api.stripe.com/v1";

export function isStripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

function key(): string {
  const k = process.env.STRIPE_SECRET_KEY;
  if (!k) throw new Error("STRIPE_SECRET_KEY not configured");
  return k;
}

function form(params: Record<string, string | number | boolean | undefined | null>): string {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    body.append(k, String(v));
  }
  return body.toString();
}

async function stripeFetch(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, string | number | boolean | undefined | null>,
  opts?: { idempotencyKey?: string },
): Promise<any> {
  const url = `${STRIPE_API}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key()}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  // Stripe guarantees exactly-once semantics for any POST that includes a
  // stable Idempotency-Key header — replays return the original response
  // instead of creating a duplicate charge. We thread this through for
  // payment-intent creation so retries can't double-charge.
  if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const init: RequestInit = { method, headers };
  if (body) init.body = form(body);
  const res = await fetch(url, init);
  const json = (await res.json()) as any;
  if (!res.ok) {
    const msg = json?.error?.message || `Stripe error: ${res.status}`;
    const err: any = new Error(msg);
    err.stripe = json;
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function getOrCreateStripeCustomer(user: {
  id: string;
  phone: string;
  email?: string | null;
  name?: string | null;
  stripeCustomerId?: string | null;
}): Promise<string> {
  // Treat any pre-existing mock customer id as absent when real Stripe is
  // configured — otherwise users created in demo mode would carry a
  // `cus_mock_*` id that Stripe will reject (e.g. when creating SetupIntents).
  const existing = user.stripeCustomerId;
  const isMock = !!existing && existing.startsWith("cus_mock_");
  if (existing && !(isMock && isStripeConfigured())) {
    return existing;
  }

  if (!isStripeConfigured()) {
    const mockId = `cus_mock_${user.id}`;
    await db.update(usersTable).set({ stripeCustomerId: mockId }).where(eq(usersTable.id, user.id));
    return mockId;
  }

  const customer = await stripeFetch("POST", "/customers", {
    phone: user.phone,
    email: user.email ?? undefined,
    name: user.name ?? undefined,
    "metadata[userId]": user.id,
  });
  await db.update(usersTable).set({ stripeCustomerId: customer.id }).where(eq(usersTable.id, user.id));
  return customer.id;
}

export async function createEphemeralKey(customerId: string): Promise<{ id: string; secret: string }> {
  // Stripe requires a Stripe-Version header for ephemeral keys.
  const res = await fetch(`${STRIPE_API}/ephemeral_keys`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
    },
    body: form({ customer: customerId }),
  });
  const json = (await res.json()) as any;
  if (!res.ok) {
    const err: any = new Error(json?.error?.message || `Stripe error: ${res.status}`);
    err.stripe = json;
    throw err;
  }
  return { id: json.id, secret: json.secret };
}

export async function createSetupIntent(customerId: string): Promise<{ id: string; client_secret: string }> {
  const intent = await stripeFetch("POST", "/setup_intents", {
    customer: customerId,
    "payment_method_types[]": "card",
    usage: "off_session",
  });
  return { id: intent.id, client_secret: intent.client_secret };
}

export async function retrieveSetupIntent(setupIntentId: string): Promise<{
  id: string;
  status: string;
  customer: string | null;
  payment_method: string | null;
  client_secret: string;
}> {
  return stripeFetch("GET", `/setup_intents/${setupIntentId}`);
}

export async function retrievePaymentMethod(pmId: string): Promise<{
  id: string;
  card: { brand: string; last4: string; exp_month: number; exp_year: number };
  billing_details: { name?: string | null };
}> {
  return stripeFetch("GET", `/payment_methods/${pmId}`);
}

export async function attachPaymentMethod(pmId: string, customerId: string): Promise<void> {
  await stripeFetch("POST", `/payment_methods/${pmId}/attach`, { customer: customerId });
}

export async function detachPaymentMethod(pmId: string): Promise<void> {
  try {
    await stripeFetch("POST", `/payment_methods/${pmId}/detach`);
  } catch {
    // Best-effort detach (e.g., already detached)
  }
}

export async function createPaymentIntent(args: {
  customerId: string;
  amountCents: number;
  currency?: string;
  metadata?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<{ id: string; client_secret: string; status: string; amount: number }> {
  const params: Record<string, string | number | boolean> = {
    amount: args.amountCents,
    currency: args.currency || "usd",
    customer: args.customerId,
    "automatic_payment_methods[enabled]": true,
  };
  for (const [k, v] of Object.entries(args.metadata || {})) {
    params[`metadata[${k}]`] = v;
  }
  return stripeFetch("POST", "/payment_intents", params, {
    idempotencyKey: args.idempotencyKey,
  });
}

export async function retrievePaymentIntent(piId: string): Promise<{
  id: string;
  status: string;
  amount: number;
  currency: string;
  customer: string | null;
  metadata: Record<string, string>;
}> {
  return stripeFetch("GET", `/payment_intents/${piId}`);
}

/**
 * Issue a full refund against a previously-succeeded PaymentIntent.
 *
 * Used to refund birthday-scheduled gifts when the sender cancels before
 * the delivery date. Caller is responsible for skipping mock intents
 * (`pi_mock_*`) when running without Stripe configured.
 *
 * The idempotency key prevents accidental double-refunds on retry — Stripe
 * will replay the original response for the same key.
 */
export async function refundPaymentIntent(args: {
  paymentIntentId: string;
  reason?: "requested_by_customer" | "duplicate" | "fraudulent";
  metadata?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<{ id: string; status: string; amount: number }> {
  const params: Record<string, string | number | boolean> = {
    payment_intent: args.paymentIntentId,
  };
  if (args.reason) params.reason = args.reason;
  for (const [k, v] of Object.entries(args.metadata || {})) {
    params[`metadata[${k}]`] = v;
  }
  return stripeFetch("POST", "/refunds", params, {
    idempotencyKey: args.idempotencyKey,
  });
}

export async function chargeOffSession(args: {
  customerId: string;
  paymentMethodId: string;
  amountCents: number;
  currency?: string;
  metadata?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<{ id: string; status: string; client_secret?: string }> {
  const params: Record<string, string | number | boolean> = {
    amount: args.amountCents,
    currency: args.currency || "usd",
    customer: args.customerId,
    payment_method: args.paymentMethodId,
    confirm: true,
    off_session: true,
  };
  for (const [k, v] of Object.entries(args.metadata || {})) {
    params[`metadata[${k}]`] = v;
  }
  return stripeFetch("POST", "/payment_intents", params, {
    idempotencyKey: args.idempotencyKey,
  });
}
