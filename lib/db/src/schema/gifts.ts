import { pgTable, text, timestamp, numeric, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { restaurantsTable } from "./restaurants";

export const giftsTable = pgTable("gifts", {
  id: text("id").primaryKey(),
  senderId: text("sender_id").references(() => usersTable.id),
  recipientPhone: text("recipient_phone").notNull(),
  recipientName: text("recipient_name"),
  recipientId: text("recipient_id").references(() => usersTable.id),
  restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id),
  items: jsonb("items").notNull(),
  message: text("message"),
  occasion: text("occasion"),
  subtotal: numeric("subtotal", { precision: 10, scale: 2 }).notNull(),
  feeAmount: numeric("fee_amount", { precision: 10, scale: 2 }).notNull(),
  feePercent: numeric("fee_percent", { precision: 5, scale: 2 }).notNull(),
  totalAmount: numeric("total_amount", { precision: 10, scale: 2 }).notNull(),
  // status values: "scheduled" | "pending" | "paid" | "redeemed" | "expired" | "refunded".
  // "scheduled" gifts are charged at purchase but held until `scheduledFor`,
  // when a daily worker fires the SMS/push and transitions them to "paid".
  status: text("status").notNull().default("pending"),
  qrCode: text("qr_code"),
  redemptionCode: text("redemption_code"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  // When set, the gift is held in `scheduled` status until this date, then
  // notifications fire and it becomes `paid`. Used for birthday delivery.
  scheduledFor: timestamp("scheduled_for"),
  expirationDate: timestamp("expiration_date"),
  redeemedAt: timestamp("redeemed_at"),
  redeemedBy: text("redeemed_by"),
  redemptionMethod: text("redemption_method"),
  // Cover-a-tab fields
  giftType: text("gift_type").notNull().default("menu"),  // "menu" | "tab"
  checkNumber: text("check_number"),
  // Thank-you / reaction loop. Recipient sends one of: short text, photo, or
  // video clip back to the sender after redemption. `thankYouMediaType` is
  // "photo" | "video" | null. `thankYouMediaUrl` is an objectPath served via
  // GET /gifts/:id/thank-you/media.
  thankYouText: text("thank_you_text"),
  thankYouMediaUrl: text("thank_you_media_url"),
  thankYouMediaType: text("thank_you_media_type"),
  thankYouSentAt: timestamp("thank_you_sent_at"),
  // Gift wrapping: cover-art theme id, optional voice memo (objectPath URL +
  // duration in whole seconds, capped at 30s). The theme id maps to the
  // `COVER_ART_THEMES` config in the mobile app and drives both the wrapping
  // step in the builder and the recipient's reveal animation.
  coverArtTheme: text("cover_art_theme"),
  voiceMemoUrl: text("voice_memo_url"),
  voiceMemoSeconds: integer("voice_memo_seconds"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const otpCodesTable = pgTable("otp_codes", {
  id: text("id").primaryKey(),
  phone: text("phone").notNull(),
  code: text("code").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  used: integer("used").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const authTokensTable = pgTable("auth_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => usersTable.id),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertGiftSchema = createInsertSchema(giftsTable).omit({ createdAt: true, updatedAt: true });
export type InsertGift = z.infer<typeof insertGiftSchema>;
export type Gift = typeof giftsTable.$inferSelect;
