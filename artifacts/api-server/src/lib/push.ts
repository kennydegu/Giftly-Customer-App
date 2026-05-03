// Expo push notification helper. Uses the public Expo Push API.
// Failures never throw — they log and return so callers don't block.

import { logger } from "./logger";
import { db } from "@workspace/db";
import { pushTokensTable, usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";

interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

function isValidExpoToken(token: string): boolean {
  return /^Expo(?:nent)?PushToken\[[^\]]+\]$/.test(token);
}

export async function sendPushNotification(token: string | null | undefined, payload: PushPayload): Promise<void> {
  if (!token) {
    logger.debug({ payload }, "sendPushNotification: no token, skipping");
    return;
  }
  if (!isValidExpoToken(token)) {
    logger.warn({ token: token.slice(0, 12) + "…" }, "sendPushNotification: invalid token format, skipping");
    return;
  }
  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: token,
        sound: "default",
        title: payload.title,
        body: payload.body,
        data: payload.data || {},
      }),
    });
    interface ExpoPushTicket {
      status?: "ok" | "error";
      message?: string;
      details?: Record<string, unknown>;
    }
    interface ExpoPushResponse {
      data?: ExpoPushTicket | ExpoPushTicket[];
      errors?: Array<{ code?: string; message?: string }>;
    }
    const json = (await res.json().catch(() => null)) as ExpoPushResponse | null;
    if (!res.ok) {
      logger.warn({ status: res.status, json }, "Expo push API non-2xx");
      return;
    }
    const ticket = Array.isArray(json?.data) ? json?.data[0] : json?.data;
    if (ticket?.status === "error") {
      logger.warn({ ticket }, "Expo push ticket error");
    } else {
      logger.info({ title: payload.title }, "Push sent");
    }
  } catch (err) {
    logger.warn({ err }, "sendPushNotification failed (swallowed)");
  }
}

/** Look up the most recent push token for a user. Returns null if none. */
export async function getPushTokenForUserId(userId: string): Promise<string | null> {
  try {
    const rows = await db
      .select()
      .from(pushTokensTable)
      .where(eq(pushTokensTable.userId, userId))
      .orderBy(pushTokensTable.updatedAt);
    if (!rows.length) return null;
    return rows[rows.length - 1].token;
  } catch (err) {
    logger.warn({ err, userId }, "getPushTokenForUserId failed");
    return null;
  }
}

/** Look up the most recent push token for a user identified by phone. */
export async function getPushTokenForPhone(phone: string): Promise<string | null> {
  try {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.phone, phone)).limit(1);
    if (!user) return null;
    return await getPushTokenForUserId(user.id);
  } catch (err) {
    logger.warn({ err, phone }, "getPushTokenForPhone failed");
    return null;
  }
}
