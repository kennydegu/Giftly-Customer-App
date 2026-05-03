import { Router } from "express";
import { db } from "@workspace/db";
import {
  usersTable,
  userFavoriteRestaurantsTable,
  userFavoriteMenuItemsTable,
  restaurantsTable,
  menuItemsTable,
} from "@workspace/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../lib/auth";

const router = Router();

const DIETARY_OPTIONS = [
  "vegetarian", "vegan", "pescatarian", "halal", "kosher",
  "gluten-free", "dairy-free", "keto", "low-carb", "none",
] as const;

const ALLERGY_OPTIONS = [
  "peanuts", "tree_nuts", "shellfish", "dairy", "eggs",
  "soy", "wheat", "sesame", "fish",
] as const;

const GENDER_OPTIONS = ["male", "female", "non_binary", "prefer_not_to_say"] as const;

function serializeUser(user: any) {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    profilePhoto: user.profilePhoto,
    giftBalance: Number(user.giftBalance) || 0,
    country: user.country,
    city: user.city,
    gender: user.gender,
    birthday: user.birthday,
    dietaryPreferences: user.dietaryPreferences || [],
    allergies: user.allergies || [],
    favoritesVisible: user.favoritesVisible !== false,
    createdAt: user.createdAt,
  };
}

router.get("/users/me", requireAuth, async (req, res) => {
  const user = (req as any).user;
  res.json(serializeUser(user));
});

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().nullable().optional(),
  profilePhoto: z.string().nullable().optional(),
  country: z.string().max(100).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  gender: z.enum(GENDER_OPTIONS).nullable().optional(),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dietaryPreferences: z.array(z.string().max(50)).max(20).optional(),
  // Allow custom allergies (e.g. "Other" free-text), validated as short strings.
  allergies: z.array(z.string().min(1).max(50)).max(20).optional(),
  favoritesVisible: z.boolean().optional(),
});

router.patch("/users/me", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
  }

  const updates: any = { updatedAt: new Date() };
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) updates[key] = value;
  }

  await db.update(usersTable).set(updates).where(eq(usersTable.id, user.id));
  const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
  res.json(serializeUser(updated));
});

// ---- Favorites ----

router.get("/users/me/favorites", requireAuth, async (req, res) => {
  const user = (req as any).user;

  const favRestRows = await db
    .select({ restaurantId: userFavoriteRestaurantsTable.restaurantId })
    .from(userFavoriteRestaurantsTable)
    .where(eq(userFavoriteRestaurantsTable.userId, user.id));
  const favItemRows = await db
    .select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
    .from(userFavoriteMenuItemsTable)
    .where(eq(userFavoriteMenuItemsTable.userId, user.id));

  const restaurantIds = favRestRows.map((r) => r.restaurantId);
  const menuItemIds = favItemRows.map((r) => r.menuItemId);

  const [restaurants, menuItems] = await Promise.all([
    restaurantIds.length
      ? db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restaurantIds))
      : Promise.resolve([] as any[]),
    menuItemIds.length
      ? db.select().from(menuItemsTable).where(inArray(menuItemsTable.id, menuItemIds))
      : Promise.resolve([] as any[]),
  ]);

  res.json({
    restaurantIds,
    menuItemIds,
    restaurants: restaurants.map((r) => ({
      ...r,
      rating: r.rating ? Number(r.rating) : null,
      latitude: r.latitude ? Number(r.latitude) : null,
      longitude: r.longitude ? Number(r.longitude) : null,
    })),
    menuItems: menuItems.map((m) => ({
      ...m,
      price: Number(m.price),
    })),
  });
});

router.post("/users/me/favorites/restaurants/:id", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  const [restaurant] = await db.select({ id: restaurantsTable.id }).from(restaurantsTable).where(eq(restaurantsTable.id, id)).limit(1);
  if (!restaurant) return res.status(404).json({ error: "Restaurant not found" });

  await db
    .insert(userFavoriteRestaurantsTable)
    .values({ userId: user.id, restaurantId: id })
    .onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/users/me/favorites/restaurants/:id", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  await db
    .delete(userFavoriteRestaurantsTable)
    .where(and(
      eq(userFavoriteRestaurantsTable.userId, user.id),
      eq(userFavoriteRestaurantsTable.restaurantId, id),
    ));
  res.json({ ok: true });
});

router.post("/users/me/favorites/menu-items/:id", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  const [item] = await db.select({ id: menuItemsTable.id }).from(menuItemsTable).where(eq(menuItemsTable.id, id)).limit(1);
  if (!item) return res.status(404).json({ error: "Menu item not found" });

  await db
    .insert(userFavoriteMenuItemsTable)
    .values({ userId: user.id, menuItemId: id })
    .onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/users/me/favorites/menu-items/:id", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const { id } = req.params;
  await db
    .delete(userFavoriteMenuItemsTable)
    .where(and(
      eq(userFavoriteMenuItemsTable.userId, user.id),
      eq(userFavoriteMenuItemsTable.menuItemId, id),
    ));
  res.json({ ok: true });
});

// ---- Public profile lookup for gift senders ----
// Returns ONLY fields the recipient marked visible. Never email/birthday/gender/phone.
router.get("/users/by-phone/:phone/public-profile", requireAuth, async (req, res) => {
  const phone = String(req.params.phone || "").trim();
  if (!phone.startsWith("+") || phone.length < 8) {
    return res.status(400).json({ error: "Invalid phone format (E.164 expected)" });
  }

  const [target] = await db.select().from(usersTable).where(eq(usersTable.phone, phone)).limit(1);
  if (!target) return res.json({ exists: false });

  if (target.favoritesVisible === false) {
    // Favorites/dietary/location are hidden, but allergies always ship for safety.
    return res.json({
      exists: true,
      sharingEnabled: false,
      name: target.name,
      allergies: target.allergies || [],
    });
  }

  const [favRestRows, favItemRows] = await Promise.all([
    db.select({ restaurantId: userFavoriteRestaurantsTable.restaurantId })
      .from(userFavoriteRestaurantsTable)
      .where(eq(userFavoriteRestaurantsTable.userId, target.id)),
    db.select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
      .from(userFavoriteMenuItemsTable)
      .where(eq(userFavoriteMenuItemsTable.userId, target.id)),
  ]);

  const restaurantIds = favRestRows.map((r) => r.restaurantId);
  const menuItemIds = favItemRows.map((r) => r.menuItemId);

  const [restaurants, menuItems] = await Promise.all([
    restaurantIds.length
      ? db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restaurantIds))
      : Promise.resolve([] as any[]),
    menuItemIds.length
      ? db.select().from(menuItemsTable).where(inArray(menuItemsTable.id, menuItemIds))
      : Promise.resolve([] as any[]),
  ]);

  res.json({
    exists: true,
    sharingEnabled: true,
    name: target.name,
    city: target.city,
    country: target.country,
    dietaryPreferences: target.dietaryPreferences || [],
    allergies: target.allergies || [],
    favoriteRestaurants: restaurants.map((r) => ({
      id: r.id,
      name: r.name,
      cuisineType: r.cuisineType,
      city: r.city,
      photos: r.photos,
      priceRange: r.priceRange,
    })),
    favoriteMenuItems: menuItems.map((m) => ({
      id: m.id,
      name: m.name,
      restaurantId: m.restaurantId,
      price: Number(m.price),
      photo: m.photo,
      category: m.category,
    })),
  });
});

export default router;
