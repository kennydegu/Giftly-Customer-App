import { pgTable, text, timestamp, numeric, boolean, date, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { restaurantsTable, menuItemsTable } from "./restaurants";

export const usersTable = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  phone: text("phone").notNull().unique(),
  email: text("email"),
  profilePhoto: text("profile_photo"),
  giftBalance: numeric("gift_balance", { precision: 10, scale: 2 }).default("0"),
  isVerified: boolean("is_verified").default(false),
  stripeCustomerId: text("stripe_customer_id"),
  // Account details for richer gift recommendations
  country: text("country"),
  city: text("city"),
  gender: text("gender"),                          // "male" | "female" | "non_binary" | "prefer_not_to_say"
  birthday: date("birthday"),                      // optional, for birthday-gift prompts
  dietaryPreferences: text("dietary_preferences").array(),
  allergies: text("allergies").array(),
  favoritesVisible: boolean("favorites_visible").default(true),
  // Per-category sharing flags. Only meaningful when favoritesVisible is true
  // (favoritesVisible acts as the master kill switch). Each defaults to true
  // so existing users keep their current behavior after migration.
  shareLocation: boolean("share_location").default(true).notNull(),
  shareDietary: boolean("share_dietary").default(true).notNull(),
  shareAllergies: boolean("share_allergies").default(true).notNull(),
  shareFavorites: boolean("share_favorites").default(true).notNull(),
  // Sensitive-by-default categories: opt-in only (default false) so existing
  // users don't suddenly start exposing their birthday or gift history.
  shareBirthday: boolean("share_birthday").default(false).notNull(),
  shareGiftHistory: boolean("share_gift_history").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const userFavoriteRestaurantsTable = pgTable(
  "user_favorite_restaurants",
  {
    userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.restaurantId] }) }),
);

export const userFavoriteMenuItemsTable = pgTable(
  "user_favorite_menu_items",
  {
    userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    menuItemId: text("menu_item_id").notNull().references(() => menuItemsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.userId, t.menuItemId] }) }),
);

export const insertUserSchema = createInsertSchema(usersTable).omit({ createdAt: true, updatedAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
export type UserFavoriteRestaurant = typeof userFavoriteRestaurantsTable.$inferSelect;
export type UserFavoriteMenuItem = typeof userFavoriteMenuItemsTable.$inferSelect;
