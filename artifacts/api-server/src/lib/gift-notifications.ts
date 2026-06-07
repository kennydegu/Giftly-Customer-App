import type { Logger } from "pino";
import {
  sendPushToUserIfAllowed,
  sendPushToPhoneIfAllowed,
} from "./notification-prefs";
import { enqueueGiftSms, attemptOutboxRowById } from "./notification-outbox";

/**
 * Announce a gift that has been confirmed `paid`: a recipient SMS plus
 * sender/recipient push. This is the SINGLE place that announces a non-scheduled
 * gift to the recipient — POST /api/gifts sends no recipient SMS, because a gift
 * in `pending` status hasn't actually been charged yet.
 *
 * Called from two places that must stay in sync: the synchronous payment
 * confirmation in routes/payments.ts, and the asynchronous Stripe webhook
 * reconciliation (routes/webhooks.ts) that recovers gifts whose client died
 * after the charge succeeded.
 *
 * The recipient SMS is **durably queued** to the notification outbox (awaited,
 * so it's persisted before we report success), then sent immediately on a
 * best-effort basis; the outbox worker retries if that send fails. Push stays
 * best-effort — it only reaches app users and isn't the critical delivery.
 */
export async function announceGiftPaid(opts: {
  giftId: string;
  senderUserId: string;
  senderName: string | null;
  recipientPhone: string;
  restaurantName: string;
  isTab: boolean;
  log: Logger;
}): Promise<void> {
  const { giftId, senderUserId, recipientPhone, restaurantName, isTab, log } = opts;
  const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
  const giftLink = `https://giftly.app/gift/${giftId}`;
  const who = opts.senderName || "Someone";
  const what = isTab
    ? `is covering your tab at ${restaurantName}`
    : `sent you a gift at ${restaurantName}`;
  const smsBody = `${who} ${what} on Giftly! Download the app to claim it: ${downloadUrl} (Gift link: ${giftLink})`;

  // Durable: persist the intent before returning, so a crash can't lose it.
  let outboxId: string | undefined;
  try {
    outboxId = await enqueueGiftSms({
      toPhone: recipientPhone,
      prefKey: "sms_orderConfirmations",
      body: smsBody,
      giftId,
    });
  } catch (err) {
    log.error({ err, giftId, recipientPhone }, "Failed to enqueue gift SMS to outbox");
  }

  // Immediate best-effort send for the happy path; worker is the safety net.
  if (outboxId) {
    void attemptOutboxRowById(outboxId).catch((err) =>
      log.error({ err, giftId, outboxId }, "Immediate gift SMS attempt threw"),
    );
  }

  void (async () => {
    try {
      await sendPushToUserIfAllowed(senderUserId, "push_orderStatus", {
        title: "Gift sent! 🎁",
        body: `Your gift is on its way. They're going to love it.`,
        data: { type: "gift_sent", giftId },
      });
      await sendPushToPhoneIfAllowed(recipientPhone, "push_giftReceived", {
        title: "You've got a gift! 🎁",
        body: "Someone special sent you something. Tap to unwrap it.",
        data: { type: "gift_received", giftId },
      });
    } catch (e) {
      log.warn({ e }, "post-payment push notifications failed");
    }
  })();
}
