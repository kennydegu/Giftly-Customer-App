import { pgTable, text, timestamp, numeric, jsonb, boolean } from "drizzle-orm/pg-core";
import { restaurantsTable } from "./restaurants";

export const tabChecksTable = pgTable("tab_checks", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id),
  checkNumber: text("check_number").notNull(),
  tableNumber: text("table_number"),
  serverName: text("server_name"),
  items: jsonb("items").notNull().default([]),
  subtotal: numeric("subtotal", { precision: 10, scale: 2 }).notNull(),
  status: text("status").notNull().default("open"),
  coveredByGiftId: text("covered_by_gift_id"),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type TabCheck = typeof tabChecksTable.$inferSelect;
