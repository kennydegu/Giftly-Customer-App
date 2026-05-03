import { pgTable, text, timestamp, numeric, boolean, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const restaurantsTable = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull(),
  state: text("state"),
  zip: text("zip"),
  phone: text("phone"),
  website: text("website"),
  cuisineType: text("cuisine_type"),
  hours: text("hours"),
  photos: text("photos").array(),
  latitude: numeric("latitude", { precision: 9, scale: 6 }),
  longitude: numeric("longitude", { precision: 9, scale: 6 }),
  rating: numeric("rating", { precision: 3, scale: 1 }),
  reviewCount: integer("review_count").default(0),
  priceRange: text("price_range"),
  description: text("description"),
  isPartner: boolean("is_partner").default(false),
  isFeatured: boolean("is_featured").default(false),
  isActive: boolean("is_active").default(true),
  stripeAccountId: text("stripe_account_id"),
  merchantEmail: text("merchant_email"),
  merchantPhone: text("merchant_phone"),
  // POS integration for "Cover a Tab"
  posType: text("pos_type").default("none"),      // "none" | "custom" | "toast" | "square" | "clover"
  posApiEndpoint: text("pos_api_endpoint"),       // base URL for custom POS API
  posApiKey: text("pos_api_key"),                 // bearer token for POS API
  posEnabled: boolean("pos_enabled").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const menuItemsTable = pgTable("menu_items", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurantsTable.id),
  name: text("name").notNull(),
  description: text("description"),
  price: numeric("price", { precision: 10, scale: 2 }).notNull(),
  photo: text("photo"),
  category: text("category").notNull(),
  dietaryTags: text("dietary_tags").array(),
  isActive: boolean("is_active").default(true),
  isPopular: boolean("is_popular").default(false),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertRestaurantSchema = createInsertSchema(restaurantsTable).omit({ createdAt: true, updatedAt: true });
export const insertMenuItemSchema = createInsertSchema(menuItemsTable).omit({ createdAt: true });
export type InsertRestaurant = z.infer<typeof insertRestaurantSchema>;
export type InsertMenuItem = z.infer<typeof insertMenuItemSchema>;
export type Restaurant = typeof restaurantsTable.$inferSelect;
export type MenuItem = typeof menuItemsTable.$inferSelect;
