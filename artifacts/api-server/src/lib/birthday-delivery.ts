// Birthday-scheduled gift delivery worker.
//
// Gifts created with a future `scheduledFor` date are charged immediately but
// held in `status='scheduled'`. This worker scans daily for scheduled gifts
// whose delivery date has arrived (or passed), fires the SMS + push that
// would normally go out at gift creation, and transitions them to `paid`.
//
// Designed to be safe to re-run: only matches `status='scheduled'`, then
// updates each row individually to `paid` so a concurrent run can't double-fire.

import { db } from "@workspace/db";
import { giftsTable, restaurantsTable, usersTable } from "@workspace/db/schema";
import { and, eq, lte, sql } from "drizzle-orm";
import { logger } from "./logger";
import {
  sendPushToPhoneIfAllowed,
  sendPushToUserIfAllowed,
  sendSmsToPhoneIfAllowed,
} from "./notification-prefs";

export interface BirthdayDeliveryResult {
  scanned: number;
  delivered: number;
  failed: number;
}

export async function runBirthdayDelivery(now: Date = new Date()): Promise<BirthdayDeliveryResult> {
  const due = await db
    .select()
    .from(giftsTable)
    .where(
      and(
        eq(giftsTable.status, "scheduled"),
        lte(giftsTable.scheduledFor, now),
      ),
    );

  let delivered = 0;
  let failed = 0;

  for (const gift of due) {
    try {
      // Atomic flip: only transition rows that are still `scheduled` so
      // overlapping runs (or a manual trigger + cron) can't double-deliver.
      const updated = await db
        .update(giftsTable)
        .set({ status: "paid", updatedAt: new Date() })
        .where(and(eq(giftsTable.id, gift.id), eq(giftsTable.status, "scheduled")))
        .returning({ id: giftsTable.id });

      if (updated.length === 0) {
        // Already claimed by another runner OR cancelled by the sender
        // (status flipped to `refunded` via POST /gifts/:id/cancel) —
        // either way, skip silently. The CAS guarantees we never deliver
        // a gift the sender has pulled back.
        continue;
      }

      const [restaurant] = await db
        .select({ name: restaurantsTable.name })
        .from(restaurantsTable)
        .where(eq(restaurantsTable.id, gift.restaurantId))
        .limit(1);

      const sender = gift.senderId
        ? (
            await db
              .select({ name: usersTable.name })
              .from(usersTable)
              .where(eq(usersTable.id, gift.senderId))
              .limit(1)
          )[0]
        : undefined;

      const restaurantName = restaurant?.name || "a restaurant";
      const senderName = sender?.name || "Someone";
      const isTab = gift.giftType === "tab";

      // Recipient SMS — same friendly copy used at gift creation, with a small
      // birthday flourish so the recipient knows why it landed today.
      const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
      const giftLink = `https://giftly.app/gift/${gift.id}`;
      const what = isTab
        ? `is covering your tab at ${restaurantName}`
        : `sent you a gift at ${restaurantName}`;
      const smsBody = `🎂 Happy birthday! ${senderName} ${what} on Giftly. Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;

      void sendSmsToPhoneIfAllowed(
        gift.recipientPhone,
        "sms_orderConfirmations",
        smsBody,
      ).catch((err) => {
        logger.error({ err, giftId: gift.id }, "Birthday delivery SMS threw");
      });

      // Push notifications — recipient + sender, same pattern as immediate gifts.
      const recipientLabel = gift.recipientName || "your recipient";
      void (async () => {
        try {
          if (gift.senderId) {
            await sendPushToUserIfAllowed(gift.senderId, "push_orderStatus", {
              title: "Birthday gift delivered! 🎂",
              body: `Your gift just landed for ${recipientLabel}. Hope it makes their day.`,
              data: { type: "gift_sent", giftId: gift.id },
            });
          }
          await sendPushToPhoneIfAllowed(gift.recipientPhone, "push_giftReceived", {
            title: "Happy birthday! 🎂",
            body: "Someone special sent you a gift. Tap to unwrap it.",
            data: { type: "gift_received", giftId: gift.id },
          });
        } catch (err) {
          logger.warn({ err, giftId: gift.id }, "Birthday delivery push failed");
        }
      })();

      delivered += 1;
    } catch (err) {
      failed += 1;
      logger.error({ err, giftId: gift.id }, "Birthday delivery failed for gift");
    }
  }

  if (due.length > 0) {
    logger.info(
      { scanned: due.length, delivered, failed },
      "Birthday delivery worker run complete",
    );
  }

  return { scanned: due.length, delivered, failed };
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;

/**
 * Start the daily birthday-delivery scheduler. Runs once at boot (so a
 * fresh deploy catches up on any past-due scheduled gifts) and then every
 * 24 hours via `setInterval`. Idempotent — calling twice is a no-op.
 */
export function startBirthdayDeliveryScheduler(): void {
  if (timer) return;

  // Initial run shortly after boot — non-blocking.
  setTimeout(() => {
    void runBirthdayDelivery().catch((err) => {
      logger.error({ err }, "Initial birthday delivery run failed");
    });
  }, 5_000);

  timer = setInterval(() => {
    void runBirthdayDelivery().catch((err) => {
      logger.error({ err }, "Scheduled birthday delivery run failed");
    });
  }, ONE_DAY_MS);

  // Don't keep the event loop alive just for the scheduler in tests/scripts.
  if (typeof timer.unref === "function") timer.unref();

  logger.info({ intervalMs: ONE_DAY_MS }, "Birthday delivery scheduler started");
}
