import { pgTable, text, timestamp, numeric, jsonb, boolean } from "drizzle-orm/pg-core";
import { restaurantsTable } from "./restaurants";
import { giftsTable } from "./gifts";

export const tabChecksTable = pgTable("tab_checks", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id),
  checkNumber: text("check_number").notNull(),
  tableNumber: text("table_number"),
  serverName: text("server_name"),
  items: jsonb("items").notNull().default([]),
  subtotal: numeric("subtotal", { precision: 10, scale: 2 }).notNull(),
  status: text("status").notNull().default("open"),
  // FK to the gift that covered this tab. Nullable (uncovered checks) and
  // set-null on gift delete so removing a gift never orphans/blocks a check.
  coveredByGiftId: text("covered_by_gift_id").references(() => giftsTable.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type TabCheck = typeof tabChecksTable.$inferSelect;
