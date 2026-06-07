import { createHmac, timingSafeEqual } from "node:crypto";

// Minimal, dependency-free implementation of Stripe's webhook signature
// verification (we talk to Stripe over plain REST elsewhere, so there's no SDK
// to lean on). Mirrors Stripe's documented scheme:
//   Stripe-Signature: t=<unix>,v1=<hex hmac>[,v1=<hex hmac>...]
//   signed_payload = `${t}.${rawBody}`
//   expected = HMAC_SHA256(secret, signed_payload)
// A request is authentic if `expected` matches any provided v1 signature and
// the timestamp is within tolerance (replay protection).

export type StripeEvent = {
  id: string;
  type: string;
  data: { object: Record<string, any> };
};

export class StripeSignatureError extends Error {}

const DEFAULT_TOLERANCE_SECONDS = 5 * 60;

function parseSignatureHeader(header: string): { timestamp: number; v1: string[] } {
  let timestamp = -1;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === "t") timestamp = Number(value);
    else if (key === "v1") v1.push(value);
  }
  return { timestamp, v1 };
}

function hexEquals(a: string, b: string): boolean {
  // timingSafeEqual throws on length mismatch; guard first.
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

/**
 * Verify the signature and return the parsed event, or throw
 * StripeSignatureError. `rawBody` MUST be the exact bytes Stripe sent — never a
 * re-serialized JSON object, or the HMAC won't match.
 */
export function constructStripeEvent(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
  toleranceSeconds: number = DEFAULT_TOLERANCE_SECONDS,
): StripeEvent {
  if (!signatureHeader) {
    throw new StripeSignatureError("Missing Stripe-Signature header");
  }
  const { timestamp, v1 } = parseSignatureHeader(signatureHeader);
  if (timestamp < 0 || v1.length === 0) {
    throw new StripeSignatureError("Malformed Stripe-Signature header");
  }

  const signedPayload = `${timestamp}.${rawBody.toString("utf8")}`;
  const expected = createHmac("sha256", secret).update(signedPayload).digest("hex");
  if (!v1.some((sig) => hexEquals(sig, expected))) {
    throw new StripeSignatureError("Signature mismatch");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    throw new StripeSignatureError("Timestamp outside tolerance");
  }

  try {
    return JSON.parse(rawBody.toString("utf8")) as StripeEvent;
  } catch {
    throw new StripeSignatureError("Invalid JSON body");
  }
}
