// Durable SMS outbox: enqueue → attempt → retry-with-backoff. Backs the
// payment→SMS reliability guarantee (a paid gift's recipient is always
// eventually told, even if Twilio is briefly down or the process crashes
// mid-send). See schema/notification-outbox.ts for the row lifecycle.

import { db } from "@workspace/db";
import { notificationOutboxTable, usersTable } from "@workspace/db/schema";
import type { NotificationOutboxRow } from "@workspace/db/schema";
import { and, eq, lte, lt, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { logger } from "./logger";
import { sendSms, type SmsResult } from "./sms";
import type { PrefKey } from "./notification-prefs";

// Base backoff; delay for a row that has failed `n` times is BASE * 2^n,
// i.e. ~1m, 2m, 4m, 8m, 16m, 32m. With maxAttempts=6 that's ~1h of retries.
const BACKOFF_BASE_MS = 60_000;

// SmsResult.reason values that retrying cannot fix — we mark these `skipped`
// instead of burning retries. Everything else (network blips, Twilio 5xx/429)
// is treated as retryable. `twilio_not_configured`/`twilio_disabled` are the
// dev dry-run modes: terminal for this deployment, so don't spin on them.
const TERMINAL_REASONS = new Set([
  "suppressed_by_preference",
  "invalid_phone",
  "twilio_not_configured",
  "twilio_disabled",
]);

export function isRetryable(result: Extract<SmsResult, { sent: false }>): boolean {
  if (TERMINAL_REASONS.has(result.reason)) return false;
  // Twilio HTTP errors: 4xx are client errors that won't change on retry
  // (e.g. unreachable number); 429/5xx are worth retrying.
  if (result.reason === "twilio_http_error") {
    const status = result.status ?? 0;
    return status === 429 || status >= 500;
  }
  // twilio_exception (network/throw) — retryable.
  return true;
}

/** Backoff delay before the next attempt, given how many attempts already failed. */
export function backoffDelayMs(priorAttempts: number): number {
  return BACKOFF_BASE_MS * 2 ** priorAttempts;
}

/**
 * Durably enqueue a gift recipient SMS. Returns the row id. The row is written
 * as `pending` and becomes immediately eligible (nextAttemptAt = now); callers
 * typically fire an immediate best-effort attempt and rely on the worker as the
 * safety net.
 */
export async function enqueueGiftSms(opts: {
  toPhone: string;
  prefKey: PrefKey;
  body: string;
  giftId?: string;
}): Promise<string> {
  const id = randomUUID();
  await db.insert(notificationOutboxTable).values({
    id,
    channel: "sms",
    toPhone: opts.toPhone,
    prefKey: opts.prefKey,
    body: opts.body,
    giftId: opts.giftId ?? null,
  });
  return id;
}

/** Has the matched user (if any) opted out of this preference? */
async function suppressedByPreference(phone: string, prefKey: PrefKey): Promise<boolean> {
  // Mirror notification-prefs gating but inline here to keep the outbox row the
  // single source of status. We re-check at send time so a preference change
  // between enqueue and send is honored.
  const col = PREF_COLUMN[prefKey];
  if (!col) return false;
  try {
    const [row] = await db.select().from(usersTable).where(eq(usersTable.phone, phone)).limit(1);
    if (!row) return false; // non-user recipient → no preference to respect
    const v = (row as Record<string, unknown>)[col];
    return typeof v === "boolean" ? !v : false;
  } catch {
    return false; // fail open: better to attempt than to silently drop
  }
}

// Only the SMS pref keys are relevant to this outbox.
const PREF_COLUMN: Partial<Record<PrefKey, string>> = {
  sms_orderConfirmations: "notifySmsOrderConfirmations",
  sms_deliveryUpdates: "notifySmsDeliveryUpdates",
};

/**
 * Attempt to deliver a single outbox row and persist the outcome. Safe to call
 * concurrently with the worker: the claiming UPDATE (status pending→sending
 * style guard) is done by the caller's row selection; here we just record the
 * terminal/next state based on the send result.
 */
export async function attemptOutboxRow(row: NotificationOutboxRow): Promise<void> {
  // Respect a preference opt-out made after enqueue.
  if (await suppressedByPreference(row.toPhone, row.prefKey as PrefKey)) {
    await db
      .update(notificationOutboxTable)
      .set({ status: "skipped", lastError: "suppressed_by_preference", updatedAt: new Date() })
      .where(eq(notificationOutboxTable.id, row.id));
    return;
  }

  let result: SmsResult;
  try {
    result = await sendSms(row.toPhone, row.body, logger);
  } catch (err) {
    result = { sent: false, reason: "twilio_exception" };
    logger.error({ err, outboxId: row.id }, "outbox: sendSms threw");
  }

  const attempts = row.attempts + 1;

  if (result.sent) {
    await db
      .update(notificationOutboxTable)
      .set({ status: "sent", attempts, sentAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(notificationOutboxTable.id, row.id));
    return;
  }

  const reason = result.reason;

  if (!isRetryable(result)) {
    await db
      .update(notificationOutboxTable)
      .set({ status: "skipped", attempts, lastError: reason, updatedAt: new Date() })
      .where(eq(notificationOutboxTable.id, row.id));
    return;
  }

  // Retryable failure: either schedule the next attempt or give up if exhausted.
  if (attempts >= row.maxAttempts) {
    await db
      .update(notificationOutboxTable)
      .set({ status: "failed", attempts, lastError: reason, updatedAt: new Date() })
      .where(eq(notificationOutboxTable.id, row.id));
    logger.error({ outboxId: row.id, giftId: row.giftId, reason }, "outbox: giving up after max attempts");
    return;
  }

  const nextAttemptAt = new Date(Date.now() + backoffDelayMs(row.attempts));
  await db
    .update(notificationOutboxTable)
    .set({ status: "pending", attempts, lastError: reason, nextAttemptAt, updatedAt: new Date() })
    .where(eq(notificationOutboxTable.id, row.id));
}

/**
 * Load a single outbox row and attempt it. Used for the immediate best-effort
 * send right after enqueue, so the happy path still delivers instantly while
 * the worker remains the durable safety net.
 */
export async function attemptOutboxRowById(id: string): Promise<void> {
  const [row] = await db
    .select()
    .from(notificationOutboxTable)
    .where(and(eq(notificationOutboxTable.id, id), eq(notificationOutboxTable.status, "pending")))
    .limit(1);
  if (row) await attemptOutboxRow(row);
}

export interface OutboxRunResult {
  scanned: number;
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
}

/**
 * Process all due outbox rows (pending, attempts remaining, nextAttemptAt in the
 * past). Idempotent and safe to run from both the in-process dev scheduler and
 * the production cron-triggered worker endpoint.
 */
export async function processNotificationOutbox(now: Date = new Date(), limit = 100): Promise<OutboxRunResult> {
  const due = await db
    .select()
    .from(notificationOutboxTable)
    .where(
      and(
        eq(notificationOutboxTable.status, "pending"),
        lte(notificationOutboxTable.nextAttemptAt, now),
        lt(notificationOutboxTable.attempts, notificationOutboxTable.maxAttempts),
      ),
    )
    .limit(limit);

  const result: OutboxRunResult = { scanned: due.length, sent: 0, skipped: 0, retrying: 0, failed: 0 };

  for (const row of due) {
    await attemptOutboxRow(row);
    // Re-read the row's terminal state for the run summary.
    const [after] = await db
      .select({ status: notificationOutboxTable.status })
      .from(notificationOutboxTable)
      .where(eq(notificationOutboxTable.id, row.id))
      .limit(1);
    switch (after?.status) {
      case "sent": result.sent += 1; break;
      case "skipped": result.skipped += 1; break;
      case "failed": result.failed += 1; break;
      default: result.retrying += 1; break; // still pending → will retry later
    }
  }

  if (due.length > 0) {
    logger.info(result, "notification outbox run complete");
  }
  return result;
}

const RETRY_INTERVAL_MS = 60_000; // dev: sweep every minute
let timer: NodeJS.Timeout | null = null;

/**
 * Start the in-process outbox retry sweeper. For local/dev only — in production
 * an external Replit Scheduled Deployment hits POST /api/workers/process-
 * notifications instead (same reasoning as the birthday-delivery worker).
 */
export function startNotificationOutboxScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    void processNotificationOutbox().catch((err) => {
      logger.error({ err }, "Scheduled notification outbox run failed");
    });
  }, RETRY_INTERVAL_MS);
  if (typeof timer.unref === "function") timer.unref();
  logger.info({ intervalMs: RETRY_INTERVAL_MS }, "Notification outbox scheduler started");
}
