// Notification preferences helpers. The mobile app exposes preferences using
// snake_case channel keys (e.g. `push_giftReceived`). The DB stores them as
// camelCase boolean columns on `users`. This module bridges the two and
// provides small "send if allowed" wrappers used by gift / payment routes.

import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import {
  sendPushNotification,
  getPushTokenForUserId,
  getPushTokenForPhone,
} from "./push";
import { sendSms, type SmsResult } from "./sms";
import type { Logger } from "pino";

export const PREF_KEYS = [
  "push_giftReceived",
  "push_orderStatus",
  "push_occasions",
  "push_recommendations",
  "push_announcements",
  "sms_orderConfirmations",
  "sms_deliveryUpdates",
  "email_receipts",
  "email_weeklyDigest",
  "email_promotions",
] as const;

export type PrefKey = (typeof PREF_KEYS)[number];

export type Prefs = Record<PrefKey, boolean>;

export const DEFAULT_PREFS: Prefs = {
  push_giftReceived: true,
  push_orderStatus: true,
  push_occasions: true,
  push_recommendations: false,
  push_announcements: false,
  sms_orderConfirmations: true,
  sms_deliveryUpdates: true,
  email_receipts: true,
  email_weeklyDigest: false,
  email_promotions: false,
};

type UserRow = typeof usersTable.$inferSelect;

const COLUMN_MAP: Record<PrefKey, keyof UserRow> = {
  push_giftReceived: "notifyPushGiftReceived",
  push_orderStatus: "notifyPushOrderStatus",
  push_occasions: "notifyPushOccasions",
  push_recommendations: "notifyPushRecommendations",
  push_announcements: "notifyPushAnnouncements",
  sms_orderConfirmations: "notifySmsOrderConfirmations",
  sms_deliveryUpdates: "notifySmsDeliveryUpdates",
  email_receipts: "notifyEmailReceipts",
  email_weeklyDigest: "notifyEmailWeeklyDigest",
  email_promotions: "notifyEmailPromotions",
};

export function userToPrefs(user: UserRow): Prefs {
  const out = { ...DEFAULT_PREFS };
  for (const key of PREF_KEYS) {
    const col = COLUMN_MAP[key];
    const v = user[col];
    if (typeof v === "boolean") out[key] = v;
  }
  return out;
}

/** Build a partial DB-update object from a partial Prefs payload. */
export function prefsToColumnUpdates(
  partial: Partial<Prefs>,
): Partial<UserRow> {
  const updates: Partial<UserRow> = {};
  for (const key of PREF_KEYS) {
    const v = partial[key];
    if (typeof v === "boolean") {
      (updates as Record<string, unknown>)[COLUMN_MAP[key]] = v;
    }
  }
  return updates;
}

async function getUserPref(
  userId: string,
  key: PrefKey,
): Promise<boolean> {
  try {
    const [row] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    if (!row) return DEFAULT_PREFS[key];
    const v = row[COLUMN_MAP[key]];
    return typeof v === "boolean" ? v : DEFAULT_PREFS[key];
  } catch (err) {
    logger.warn({ err, userId, key }, "getUserPref failed; defaulting");
    return DEFAULT_PREFS[key];
  }
}

async function getUserPrefByPhone(
  phone: string,
  key: PrefKey,
): Promise<{ allowed: boolean; userExists: boolean }> {
  try {
    const [row] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.phone, phone))
      .limit(1);
    if (!row) return { allowed: DEFAULT_PREFS[key], userExists: false };
    const v = row[COLUMN_MAP[key]];
    return {
      allowed: typeof v === "boolean" ? v : DEFAULT_PREFS[key],
      userExists: true,
    };
  } catch (err) {
    logger.warn({ err, phone, key }, "getUserPrefByPhone failed; defaulting");
    return { allowed: DEFAULT_PREFS[key], userExists: false };
  }
}

/** Send a push to a user if their preference for `key` is enabled. */
export async function sendPushToUserIfAllowed(
  userId: string,
  key: PrefKey,
  payload: { title: string; body: string; data?: Record<string, unknown> },
): Promise<void> {
  const allowed = await getUserPref(userId, key);
  if (!allowed) {
    logger.debug({ userId, key }, "push suppressed by user preference");
    return;
  }
  const token = await getPushTokenForUserId(userId);
  await sendPushNotification(token, payload);
}

/** Send a push to a phone if the matched user (if any) allows it. */
export async function sendPushToPhoneIfAllowed(
  phone: string,
  key: PrefKey,
  payload: { title: string; body: string; data?: Record<string, unknown> },
): Promise<void> {
  const { allowed, userExists } = await getUserPrefByPhone(phone, key);
  if (userExists && !allowed) {
    logger.debug({ phone, key }, "push suppressed by recipient preference");
    return;
  }
  const token = await getPushTokenForPhone(phone);
  await sendPushNotification(token, payload);
}

/**
 * Send an SMS to a phone, gated on the matched user's preference. If no user
 * exists for the phone (e.g. an invite to a non-Giftly contact), the SMS is
 * sent unconditionally — there is no preference to respect.
 */
export async function sendSmsToPhoneIfAllowed(
  phone: string,
  key: PrefKey,
  body: string,
  log?: Pick<Logger, "info" | "warn" | "error">,
): Promise<SmsResult> {
  const { allowed, userExists } = await getUserPrefByPhone(phone, key);
  if (userExists && !allowed) {
    log?.info({ phone, key }, "SMS suppressed by recipient preference");
    return { sent: false, reason: "suppressed_by_preference" };
  }
  return sendSms(phone, body, log);
}
