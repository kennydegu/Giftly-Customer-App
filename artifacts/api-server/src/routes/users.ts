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

type UserRow = typeof usersTable.$inferSelect;
type RestaurantRow = typeof restaurantsTable.$inferSelect;
type MenuItemRow = typeof menuItemsTable.$inferSelect;

const GENDER_OPTIONS = ["male", "female", "non_binary", "prefer_not_to_say"] as const;

function getReqUser(req: import("express").Request): UserRow {
  return (req as unknown as { user: UserRow }).user;
}

function serializeUser(user: UserRow) {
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
  res.json(serializeUser(getReqUser(req)));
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

type UpdateUserInput = z.infer<typeof updateUserSchema>;

router.patch("/users/me", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }

  const updates: Partial<UpdateUserInput> & { updatedAt: Date } = { updatedAt: new Date() };
  for (const [key, value] of Object.entries(parsed.data) as [keyof UpdateUserInput, UpdateUserInput[keyof UpdateUserInput]][]) {
    if (value !== undefined) {
      (updates as Record<string, unknown>)[key] = value;
    }
  }

  await db.update(usersTable).set(updates).where(eq(usersTable.id, user.id));
  const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
  res.json(serializeUser(updated));
});

// ---- Favorites ----

router.get("/users/me/favorites", requireAuth, async (req, res) => {
  const user = getReqUser(req);

  const favRestRows = await db
    .select({ restaurantId: userFavoriteRestaurantsTable.restaurantId })
    .from(userFavoriteRestaurantsTable)
    .where(eq(userFavoriteRestaurantsTable.userId, user.id));
  const favItemRows = await db
    .select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
    .from(userFavoriteMenuItemsTable)
    .where(eq(userFavoriteMenuItemsTable.userId, user.id));

  const restaurantIds = favRestRows.map((r: { restaurantId: string }) => r.restaurantId);
  const menuItemIds = favItemRows.map((r: { menuItemId: string }) => r.menuItemId);

  const restaurants: RestaurantRow[] = restaurantIds.length
    ? await db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restaurantIds))
    : [];
  const menuItems: MenuItemRow[] = menuItemIds.length
    ? await db.select().from(menuItemsTable).where(inArray(menuItemsTable.id, menuItemIds))
    : [];

  res.json({
    restaurantIds,
    menuItemIds,
    restaurants: restaurants.map((r: RestaurantRow) => ({
      ...r,
      rating: r.rating ? Number(r.rating) : null,
      latitude: r.latitude ? Number(r.latitude) : null,
      longitude: r.longitude ? Number(r.longitude) : null,
    })),
    menuItems: menuItems.map((m: MenuItemRow) => ({
      ...m,
      price: Number(m.price),
    })),
  });
});

router.post("/users/me/favorites/restaurants/:id", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  const [restaurant] = await db.select({ id: restaurantsTable.id }).from(restaurantsTable).where(eq(restaurantsTable.id, id)).limit(1);
  if (!restaurant) {
    res.status(404).json({ error: "Restaurant not found" });
    return;
  }

  await db
    .insert(userFavoriteRestaurantsTable)
    .values({ userId: user.id, restaurantId: id })
    .onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/users/me/favorites/restaurants/:id", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  await db
    .delete(userFavoriteRestaurantsTable)
    .where(and(
      eq(userFavoriteRestaurantsTable.userId, user.id),
      eq(userFavoriteRestaurantsTable.restaurantId, id),
    ));
  res.json({ ok: true });
});

router.post("/users/me/favorites/menu-items/:id", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  const [item] = await db.select({ id: menuItemsTable.id }).from(menuItemsTable).where(eq(menuItemsTable.id, id)).limit(1);
  if (!item) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }

  await db
    .insert(userFavoriteMenuItemsTable)
    .values({ userId: user.id, menuItemId: id })
    .onConflictDoNothing();
  res.json({ ok: true });
});

router.delete("/users/me/favorites/menu-items/:id", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const id = String(req.params.id);
  await db
    .delete(userFavoriteMenuItemsTable)
    .where(and(
      eq(userFavoriteMenuItemsTable.userId, user.id),
      eq(userFavoriteMenuItemsTable.menuItemId, id),
    ));
  res.json({ ok: true });
});

// ---- Batch lookup: which phone numbers correspond to existing Giftly users ----
// Used by the contacts picker to surface "On Giftly" matches at the top.
// Returns minimal public info (name, photo, initials-friendly fields) — never
// emails, birthdays, gender, or preferences. Limited to 1000 phones per request.
const batchLookupSchema = z.object({
  phones: z.array(z.string().min(4).max(20)).max(1000),
});

router.post("/users/by-phones/lookup", requireAuth, async (req, res) => {
  const parsed = batchLookupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }
  const phones = Array.from(new Set(
    parsed.data.phones
      .map((p) => p.trim())
      .filter((p) => p.startsWith("+") && p.length >= 8)
  ));
  if (phones.length === 0) {
    res.json({ matches: [] });
    return;
  }

  const rows = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      profilePhoto: usersTable.profilePhoto,
    })
    .from(usersTable)
    .where(inArray(usersTable.phone, phones));

  res.json({
    matches: rows.map((r: { id: string; name: string; phone: string; profilePhoto: string | null }) => ({
      id: r.id,
      phone: r.phone,
      name: r.name,
      profilePhoto: r.profilePhoto,
    })),
  });
});

// ---- Public profile lookup for gift senders ----
// Returns ONLY fields the recipient marked visible. Never email/birthday/gender/phone.
// When favoritesVisible=false the recipient has explicitly hidden their preferences;
// we honor that fully — only returning name and existence — to match the visibility contract.
router.get("/users/by-phone/:phone/public-profile", requireAuth, async (req, res) => {
  const phone = String(req.params.phone || "").trim();
  if (!phone.startsWith("+") || phone.length < 8) {
    res.status(400).json({ error: "Invalid phone format (E.164 expected)" });
    return;
  }

  const [target] = await db.select().from(usersTable).where(eq(usersTable.phone, phone)).limit(1);
  if (!target) {
    res.json({ exists: false });
    return;
  }

  if (target.favoritesVisible === false) {
    res.json({
      exists: true,
      sharingEnabled: false,
      name: target.name,
    });
    return;
  }

  const [favRestRows, favItemRows] = await Promise.all([
    db.select({ restaurantId: userFavoriteRestaurantsTable.restaurantId })
      .from(userFavoriteRestaurantsTable)
      .where(eq(userFavoriteRestaurantsTable.userId, target.id)),
    db.select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
      .from(userFavoriteMenuItemsTable)
      .where(eq(userFavoriteMenuItemsTable.userId, target.id)),
  ]);

  const restaurantIds = favRestRows.map((r: { restaurantId: string }) => r.restaurantId);
  const menuItemIds = favItemRows.map((r: { menuItemId: string }) => r.menuItemId);

  const restaurants: RestaurantRow[] = restaurantIds.length
    ? await db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restaurantIds))
    : [];
  const menuItems: MenuItemRow[] = menuItemIds.length
    ? await db.select().from(menuItemsTable).where(inArray(menuItemsTable.id, menuItemIds))
    : [];

  res.json({
    exists: true,
    sharingEnabled: true,
    name: target.name,
    city: target.city,
    country: target.country,
    dietaryPreferences: target.dietaryPreferences || [],
    allergies: target.allergies || [],
    favoriteRestaurants: restaurants.map((r: RestaurantRow) => ({
      id: r.id,
      name: r.name,
      cuisineType: r.cuisineType,
      city: r.city,
      photos: r.photos,
      priceRange: r.priceRange,
    })),
    favoriteMenuItems: menuItems.map((m: MenuItemRow) => ({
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
