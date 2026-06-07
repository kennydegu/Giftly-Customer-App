import { pgTable, text, timestamp, integer, index } from "drizzle-orm/pg-core";

// Durable outbox for outbound notifications (currently SMS). A row is written
// BEFORE the send is attempted, so a process crash or a transient Twilio
// failure can never silently lose a recipient's "you got a gift" message — a
// worker retries any row left in `pending` with exponential backoff.
//
// status:
//   pending  — queued / awaiting (re)try; eligible when nextAttemptAt <= now
//   sent     — delivered to the provider
//   skipped  — terminal non-delivery that retrying can't fix (suppressed by the
//              recipient's preference, invalid phone, provider not configured)
//   failed   — exhausted maxAttempts without success
export const notificationOutboxTable = pgTable(
  "notification_outbox",
  {
    id: text("id").primaryKey(),
    channel: text("channel").notNull().default("sms"),
    toPhone: text("to_phone").notNull(),
    // Preference key to gate on (e.g. "sms_orderConfirmations"); see
    // notification-prefs.ts PREF_KEYS.
    prefKey: text("pref_key").notNull(),
    body: text("body").notNull(),
    // Optional back-reference for tracing/ops (not a FK so outbox rows survive
    // gift deletion and can be written before the gift row is fully settled).
    giftId: text("gift_id"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(6),
    nextAttemptAt: timestamp("next_attempt_at").defaultNow().notNull(),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    // The worker scans by (status, nextAttemptAt) to find due rows.
    dueIdx: index("notification_outbox_due_idx").on(t.status, t.nextAttemptAt),
  }),
);

export type NotificationOutboxRow = typeof notificationOutboxTable.$inferSelect;
