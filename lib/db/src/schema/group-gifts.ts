import { pgTable, text, timestamp, numeric, jsonb } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { restaurantsTable } from "./restaurants";

// Group gifting / split-a-tab pools (Task #42).
//
// One organizer creates a pool with a restaurant, items, recipient, and a
// funding target. Contributors chip in via Stripe (each contribution is its
// own PaymentIntent). When the organizer finalizes (or the target is met),
// the pool converts into a regular `giftsTable` row that the recipient
// redeems with a QR code.
//
// status:
//   "open"      — accepting contributions
//   "funded"    — target reached, awaiting organizer finalize
//   "cancelled" — organizer cancelled before finalize (no refunds in v1)
//   "sent"      — finalized into a gift; `giftId` points to the gifts row
//   "expired"   — passed the expiration date without finalizing
export const groupGiftsTable = pgTable("group_gifts", {
  id: text("id").primaryKey(),
  organizerId: text("organizer_id").notNull().references(() => usersTable.id),
  restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id),
  items: jsonb("items").notNull(),
  recipientPhone: text("recipient_phone").notNull(),
  recipientName: text("recipient_name"),
  message: text("message"),
  occasion: text("occasion"),
  targetAmount: numeric("target_amount", { precision: 10, scale: 2 }).notNull(),
  collectedAmount: numeric("collected_amount", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
  status: text("status").notNull().default("open"),
  shareCode: text("share_code").notNull().unique(),
  // Once finalized, points to the resulting gifts.id row. We also mirror
  // the resulting redemption code + QR payload onto the pool itself so
  // the organizer/contributor can re-surface it from the pool record
  // without needing to dereference the gift (the gift's recipient may
  // not be the organizer/contributors).
  giftId: text("gift_id"),
  qrCode: text("qr_code"),
  redemptionCode: text("redemption_code"),
  expirationDate: timestamp("expiration_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const groupGiftContributionsTable = pgTable("group_gift_contributions", {
  id: text("id").primaryKey(),
  groupGiftId: text("group_gift_id")
    .notNull()
    .references(() => groupGiftsTable.id, { onDelete: "cascade" }),
  contributorId: text("contributor_id").notNull().references(() => usersTable.id),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  // Unique to make contribution recording idempotent: if a client retries
  // the contribute endpoint with the same succeeded PaymentIntent, the
  // duplicate insert hits this constraint and we treat it as a no-op
  // instead of double-crediting the pool. Pending rows leave this NULL,
  // and Postgres allows multiple NULLs in a unique index.
  stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
  status: text("status").notNull().default("pending"), // pending | paid
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type GroupGift = typeof groupGiftsTable.$inferSelect;
export type GroupGiftContribution = typeof groupGiftContributionsTable.$inferSelect;
