import { Router } from "express";
import { db } from "@workspace/db";
import {
  giftsTable,
  restaurantsTable,
  menuItemsTable,
  usersTable,
  groupGiftsTable,
  groupGiftContributionsTable,
  adminSessionsTable,
} from "@workspace/db/schema";
import { eq, ilike, or, desc, count, sql, inArray, lt } from "drizzle-orm";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { geocodeAddress } from "../lib/geocoder";
import { strictLimiter } from "../lib/rate-limit";
import { encryptSecret, decryptSecret } from "../lib/secret-encryption";
import { generateId, hashToken } from "../lib/auth";

const router = Router();

const ADMIN_SECRET = process.env.ADMIN_SECRET || "giftbite-admin-dev";
const ADMIN_TOKEN_PREFIX = "admin_";

// ---------- Auth ----------

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
// Admin sessions use a 7-day sliding (inactivity) window. Shorter than the
// 30-day user window because admin is a single shared high-privilege secret:
// abandoned tokens die quickly, while an active admin is never logged out.
const ADMIN_SESSION_TTL_MS = 7 * ONE_DAY_MS;

function adminSessionExpiry(from: number = Date.now()): Date {
  return new Date(from + ADMIN_SESSION_TTL_MS);
}

function generateAdminToken(): string {
  return ADMIN_TOKEN_PREFIX + randomBytes(32).toString("hex");
}

// Constant-time password comparison so login timing can't be used to probe the
// secret. Length is leaked, which is acceptable for a static admin password.
function passwordMatches(provided: unknown): boolean {
  if (typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(ADMIN_SECRET);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function requireAdmin(req: any, res: any, next: any) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const token = auth.slice(7);

  try {
    const now = Date.now();
    const [session] = await db
      .select()
      .from(adminSessionsTable)
      .where(eq(adminSessionsTable.token, hashToken(token)))
      .limit(1);

    if (!session || session.expiresAt.getTime() < now) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    // Sliding-window refresh: extend on use, but only when the expiry has
    // drifted more than a day from a full TTL, so we write ~once/day per token
    // rather than on every request.
    if (session.expiresAt.getTime() - now < ADMIN_SESSION_TTL_MS - ONE_DAY_MS) {
      try {
        await db
          .update(adminSessionsTable)
          .set({ expiresAt: adminSessionExpiry(now) })
          .where(eq(adminSessionsTable.id, session.id));
      } catch (e) {
        req.log.warn({ e }, "admin session sliding-extend failed (non-fatal)");
      }
    }

    next();
  } catch (err) {
    req.log.error({ err }, "Admin auth middleware error");
    res.status(500).json({ error: "Internal server error" });
  }
}

router.post("/admin/auth", strictLimiter, async (req, res) => {
  try {
    const { password } = req.body;
    if (!passwordMatches(password)) {
      res.status(401).json({ error: "Invalid admin password" });
      return;
    }

    const token = generateAdminToken();
    await db.insert(adminSessionsTable).values({
      id: generateId(),
      token: hashToken(token),
      expiresAt: adminSessionExpiry(),
    });

    // Best-effort cleanup of expired sessions so the table doesn't grow
    // unbounded. Non-fatal — login should still succeed if this fails.
    db.delete(adminSessionsTable)
      .where(lt(adminSessionsTable.expiresAt, new Date()))
      .catch((e) => req.log.warn({ e }, "admin session cleanup failed"));

    res.json({ token });
  } catch (err) {
    req.log.error({ err }, "Admin auth error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/logout", requireAdmin, async (req, res) => {
  try {
    const token = req.headers.authorization!.slice(7);
    await db
      .delete(adminSessionsTable)
      .where(eq(adminSessionsTable.token, hashToken(token)));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Admin logout error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Stats ----------

router.get("/admin/stats", requireAdmin, async (req, res) => {
  try {
    const [restaurantCount] = await db
      .select({ count: count() })
      .from(restaurantsTable);
    const [userCount] = await db.select({ count: count() }).from(usersTable);
    const allGifts = await db.select().from(giftsTable);

    const totalGifts = allGifts.length;
    const pendingGifts = allGifts.filter((g) => g.status === "paid").length;
    const redeemedGifts = allGifts.filter(
      (g) => g.status === "redeemed"
    ).length;
    const totalRevenue = allGifts
      .filter((g) => g.status === "redeemed")
      .reduce((s, g) => s + Number(g.subtotal), 0);

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const revenueThisMonth = allGifts
      .filter(
        (g) =>
          g.status === "redeemed" &&
          g.redeemedAt &&
          g.redeemedAt >= startOfMonth
      )
      .reduce((s, g) => s + Number(g.subtotal), 0);

    res.json({
      totalGifts,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalUsers: userCount.count,
      totalRestaurants: restaurantCount.count,
      pendingGifts,
      redeemedGifts,
      revenueThisMonth: Math.round(revenueThisMonth * 100) / 100,
    });
  } catch (err) {
    req.log.error({ err }, "Admin stats error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Restaurants ----------

function formatRestaurant(r: typeof restaurantsTable.$inferSelect) {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    phone: r.phone,
    website: r.website,
    cuisineType: r.cuisineType,
    description: r.description,
    priceRange: r.priceRange,
    hours: r.hours,
    photos: r.photos as string[],
    isFeatured: r.isFeatured,
    isActive: r.isActive,
    rating: r.rating ? Number(r.rating) : null,
    reviewCount: r.reviewCount,
    // POS integration
    posType: r.posType || "none",
    posApiEndpoint: r.posApiEndpoint || "",
    // Decrypt for the (authenticated) admin edit form; stored encrypted at rest.
    posApiKey: r.posApiKey ? decryptSecret(r.posApiKey) : "",
    posEnabled: r.posEnabled ?? false,
    createdAt: r.createdAt.toISOString(),
  };
}

router.get("/admin/restaurants", requireAdmin, async (req, res) => {
  try {
    const { q, page = "1", limit = "20" } = req.query as Record<string, string>;
    const offset = (Number(page) - 1) * Number(limit);

    const all = await db.select().from(restaurantsTable).orderBy(desc(restaurantsTable.createdAt));
    const filtered = q
      ? all.filter(
          (r) =>
            r.name.toLowerCase().includes(q.toLowerCase()) ||
            r.city.toLowerCase().includes(q.toLowerCase()) ||
            (r.cuisineType || "").toLowerCase().includes(q.toLowerCase())
        )
      : all;

    res.json({
      restaurants: filtered.slice(offset, offset + Number(limit)).map(formatRestaurant),
      total: filtered.length,
    });
  } catch (err) {
    req.log.error({ err }, "Admin list restaurants error");
    res.status(500).json({ error: "Internal server error" });
  }
});

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

router.post("/admin/restaurants", requireAdmin, async (req, res) => {
  try {
    const {
      name,
      address,
      city,
      state,
      zip,
      phone,
      website,
      cuisineType,
      description,
      priceRange,
      hours,
      photos,
      isFeatured,
      isActive,
      rating,
      reviewCount,
    } = req.body;

    if (!name || !address || !city) {
      res.status(400).json({ error: "name, address, city are required" });
      return;
    }

    const { posType, posApiEndpoint, posApiKey, posEnabled } = req.body;
    const id = generateId();

    // Auto-geocode address — required so the restaurant shows up in nearby search
    const geo = await geocodeAddress({ address, city, state, zip });
    if (!geo) {
      res.status(400).json({
        error: "Could not geocode that address. Double-check street/city/state/ZIP and try again.",
      });
      return;
    }

    await db.insert(restaurantsTable).values({
      id,
      name,
      address,
      city,
      state: state || "",
      zip: zip || "",
      phone,
      website,
      cuisineType,
      description,
      priceRange,
      hours,
      photos: photos || [],
      latitude: geo.lat.toString(),
      longitude: geo.lng.toString(),
      isFeatured: isFeatured ?? false,
      isActive: isActive ?? true,
      rating: rating?.toString(),
      reviewCount: reviewCount || 0,
      posType: posType || "none",
      posApiEndpoint: posApiEndpoint || null,
      posApiKey: posApiKey ? encryptSecret(posApiKey) : null,
      posEnabled: posEnabled ?? false,
    });

    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, id))
      .limit(1);

    res.status(201).json({ restaurant: formatRestaurant(restaurant) });
  } catch (err) {
    req.log.error({ err }, "Admin create restaurant error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/admin/restaurants/:id", requireAdmin, async (req, res) => {
  try {
    const {
      name,
      address,
      city,
      state,
      zip,
      phone,
      website,
      cuisineType,
      description,
      priceRange,
      hours,
      photos,
      isFeatured,
      isActive,
      rating,
      reviewCount,
    } = req.body;

    const updates: Partial<typeof restaurantsTable.$inferInsert> = {};
    if (name !== undefined) updates.name = name;
    if (address !== undefined) updates.address = address;
    if (city !== undefined) updates.city = city;
    if (state !== undefined) updates.state = state;
    if (zip !== undefined) updates.zip = zip;
    if (phone !== undefined) updates.phone = phone;
    if (website !== undefined) updates.website = website;
    if (cuisineType !== undefined) updates.cuisineType = cuisineType;
    if (description !== undefined) updates.description = description;
    if (priceRange !== undefined) updates.priceRange = priceRange;
    if (hours !== undefined) updates.hours = hours;
    if (photos !== undefined) updates.photos = photos;
    if (isFeatured !== undefined) updates.isFeatured = isFeatured;
    if (isActive !== undefined) updates.isActive = isActive;
    if (rating !== undefined) updates.rating = rating?.toString();
    if (reviewCount !== undefined) updates.reviewCount = reviewCount;

    const { posType, posApiEndpoint, posApiKey, posEnabled } = req.body;
    if (posType !== undefined) (updates as any).posType = posType;
    if (posApiEndpoint !== undefined) (updates as any).posApiEndpoint = posApiEndpoint;
    if (posApiKey !== undefined) (updates as any).posApiKey = posApiKey ? encryptSecret(posApiKey) : null;
    if (posEnabled !== undefined) (updates as any).posEnabled = posEnabled;

    // Re-geocode only when an address field is actually different from what's stored
    const anyAddressInBody =
      address !== undefined || city !== undefined || state !== undefined || zip !== undefined;
    if (anyAddressInBody) {
      const [existing] = await db
        .select()
        .from(restaurantsTable)
        .where(eq(restaurantsTable.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: "Restaurant not found" });
        return;
      }
      const norm = (v: unknown) => (v == null ? "" : String(v).trim());
      const newAddress = address !== undefined ? norm(address) : norm(existing.address);
      const newCity = city !== undefined ? norm(city) : norm(existing.city);
      const newState = state !== undefined ? norm(state) : norm(existing.state);
      const newZip = zip !== undefined ? norm(zip) : norm(existing.zip);
      const addressEffectivelyChanged =
        newAddress !== norm(existing.address) ||
        newCity !== norm(existing.city) ||
        newState !== norm(existing.state) ||
        newZip !== norm(existing.zip) ||
        existing.latitude == null ||
        existing.longitude == null;

      if (addressEffectivelyChanged) {
        const geo = await geocodeAddress({
          address: newAddress,
          city: newCity,
          state: newState,
          zip: newZip,
        });
        if (!geo) {
          res.status(400).json({
            error:
              "Could not geocode that address. Double-check street/city/state/ZIP and try again.",
          });
          return;
        }
        updates.latitude = geo.lat.toString();
        updates.longitude = geo.lng.toString();
      }
    }

    await db
      .update(restaurantsTable)
      .set(updates)
      .where(eq(restaurantsTable.id, req.params.id));

    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, req.params.id))
      .limit(1);

    if (!restaurant) {
      res.status(404).json({ error: "Restaurant not found" });
      return;
    }

    res.json({ restaurant: formatRestaurant(restaurant) });
  } catch (err) {
    req.log.error({ err }, "Admin update restaurant error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/admin/restaurants/:id", requireAdmin, async (req, res) => {
  try {
    await db
      .delete(restaurantsTable)
      .where(eq(restaurantsTable.id, req.params.id));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Admin delete restaurant error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Menu Items ----------

function formatMenuItem(m: typeof menuItemsTable.$inferSelect) {
  return {
    id: m.id,
    restaurantId: m.restaurantId,
    name: m.name,
    description: m.description,
    price: Number(m.price),
    category: m.category,
    photo: m.photo,
    dietaryTags: m.dietaryTags as string[],
    isPopular: m.isPopular,
    isActive: m.isActive,
    createdAt: m.createdAt.toISOString(),
  };
}

router.get("/admin/menu-items", requireAdmin, async (req, res) => {
  try {
    const { restaurantId, q } = req.query as Record<string, string>;

    let items = restaurantId
      ? await db
          .select()
          .from(menuItemsTable)
          .where(eq(menuItemsTable.restaurantId, restaurantId))
      : await db.select().from(menuItemsTable);

    if (q) {
      items = items.filter(
        (i) =>
          i.name.toLowerCase().includes(q.toLowerCase()) ||
          (i.category || "").toLowerCase().includes(q.toLowerCase())
      );
    }

    res.json({ items: items.map(formatMenuItem), total: items.length });
  } catch (err) {
    req.log.error({ err }, "Admin list menu items error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/menu-items", requireAdmin, async (req, res) => {
  try {
    const {
      restaurantId,
      name,
      description,
      price,
      category,
      photo,
      dietaryTags,
      isPopular,
      isActive,
    } = req.body;

    if (!restaurantId || !name || price === undefined || !category) {
      res
        .status(400)
        .json({ error: "restaurantId, name, price, category are required" });
      return;
    }

    const id = generateId();
    await db.insert(menuItemsTable).values({
      id,
      restaurantId,
      name,
      description,
      price: price.toString(),
      category,
      photo,
      dietaryTags: dietaryTags || [],
      isPopular: isPopular ?? false,
      isActive: isActive ?? true,
    });

    const [item] = await db
      .select()
      .from(menuItemsTable)
      .where(eq(menuItemsTable.id, id))
      .limit(1);

    res.status(201).json({ item: formatMenuItem(item) });
  } catch (err) {
    req.log.error({ err }, "Admin create menu item error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/admin/menu-items/:id", requireAdmin, async (req, res) => {
  try {
    const {
      name,
      description,
      price,
      category,
      photo,
      dietaryTags,
      isPopular,
      isActive,
    } = req.body;

    const updates: Partial<typeof menuItemsTable.$inferInsert> = {};
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (price !== undefined) updates.price = price.toString();
    if (category !== undefined) updates.category = category;
    if (photo !== undefined) updates.photo = photo;
    if (dietaryTags !== undefined) updates.dietaryTags = dietaryTags;
    if (isPopular !== undefined) updates.isPopular = isPopular;
    if (isActive !== undefined) updates.isActive = isActive;

    await db
      .update(menuItemsTable)
      .set(updates)
      .where(eq(menuItemsTable.id, req.params.id));

    const [item] = await db
      .select()
      .from(menuItemsTable)
      .where(eq(menuItemsTable.id, req.params.id))
      .limit(1);

    if (!item) {
      res.status(404).json({ error: "Menu item not found" });
      return;
    }

    res.json({ item: formatMenuItem(item) });
  } catch (err) {
    req.log.error({ err }, "Admin update menu item error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/admin/menu-items/:id", requireAdmin, async (req, res) => {
  try {
    await db
      .delete(menuItemsTable)
      .where(eq(menuItemsTable.id, req.params.id));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Admin delete menu item error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Users ----------

router.get("/admin/users", requireAdmin, async (req, res) => {
  try {
    const { q, page = "1", limit = "20" } = req.query as Record<string, string>;
    const offset = (Number(page) - 1) * Number(limit);

    const all = await db.select().from(usersTable).orderBy(desc(usersTable.createdAt));
    const gifts = await db.select().from(giftsTable);

    const sentMap: Record<string, number> = {};
    const receivedMap: Record<string, number> = {};
    for (const g of gifts) {
      if (g.senderId) sentMap[g.senderId] = (sentMap[g.senderId] || 0) + 1;
      if (g.recipientId)
        receivedMap[g.recipientId] = (receivedMap[g.recipientId] || 0) + 1;
    }

    const filtered = q
      ? all.filter(
          (u) =>
            (u.name || "").toLowerCase().includes(q.toLowerCase()) ||
            u.phone.includes(q) ||
            (u.email || "").toLowerCase().includes(q.toLowerCase())
        )
      : all;

    res.json({
      users: filtered.slice(offset, offset + Number(limit)).map((u) => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        createdAt: u.createdAt.toISOString(),
        giftsSent: sentMap[u.id] || 0,
        giftsReceived: receivedMap[u.id] || 0,
      })),
      total: filtered.length,
    });
  } catch (err) {
    req.log.error({ err }, "Admin list users error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/admin/users/:id", requireAdmin, async (req, res) => {
  try {
    const { name, email } = req.body;
    const updates: Partial<typeof usersTable.$inferInsert> = {};
    if (name !== undefined) updates.name = name;
    if (email !== undefined) updates.email = email;

    await db
      .update(usersTable)
      .set(updates)
      .where(eq(usersTable.id, req.params.id));

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.params.id))
      .limit(1);

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (err) {
    req.log.error({ err }, "Admin update user error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Gifts ----------

async function formatGiftAdmin(g: typeof giftsTable.$inferSelect) {
  const [restaurant] = await db
    .select({ name: restaurantsTable.name })
    .from(restaurantsTable)
    .where(eq(restaurantsTable.id, g.restaurantId))
    .limit(1);

  const [sender] = await db
    .select({ phone: usersTable.phone, name: usersTable.name })
    .from(usersTable)
    .where(eq(usersTable.id, g.senderId))
    .limit(1);

  return {
    id: g.id,
    restaurantName: restaurant?.name || g.restaurantId,
    senderPhone: sender?.phone || "",
    senderName: sender?.name || "",
    recipientPhone: g.recipientPhone,
    items: g.items as any[],
    subtotal: Number(g.subtotal),
    feeAmount: Number(g.feeAmount),
    totalAmount: Number(g.totalAmount),
    status: g.status,
    occasion: g.occasion,
    message: g.message,
    createdAt: g.createdAt.toISOString(),
    expiresAt: g.expirationDate?.toISOString(),
    redeemedAt: g.redeemedAt?.toISOString(),
    scheduledFor: g.scheduledFor?.toISOString(),
  };
}

router.get("/admin/gifts", requireAdmin, async (req, res) => {
  try {
    const { status, page = "1", limit = "20", restaurantId } = req.query as Record<string, string>;
    const offset = (Number(page) - 1) * Number(limit);

    let gifts = await db
      .select()
      .from(giftsTable)
      .orderBy(desc(giftsTable.createdAt));

    if (status) gifts = gifts.filter((g) => g.status === status);
    if (restaurantId)
      gifts = gifts.filter((g) => g.restaurantId === restaurantId);

    const total = gifts.length;
    const paginated = gifts.slice(offset, offset + Number(limit));
    const formatted = await Promise.all(paginated.map(formatGiftAdmin));

    res.json({ gifts: formatted, total });
  } catch (err) {
    req.log.error({ err }, "Admin list gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/admin/gifts/:id", requireAdmin, async (req, res) => {
  try {
    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, req.params.id))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    res.json({ gift: await formatGiftAdmin(gift) });
  } catch (err) {
    req.log.error({ err }, "Admin get gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/admin/gifts/:id", requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ["pending", "paid", "redeemed", "expired", "refunded"];

    if (status && !allowedStatuses.includes(status)) {
      res.status(400).json({ error: "Invalid status" });
      return;
    }

    await db
      .update(giftsTable)
      .set({ status })
      .where(eq(giftsTable.id, req.params.id));

    const [gift] = await db
      .select()
      .from(giftsTable)
      .where(eq(giftsTable.id, req.params.id))
      .limit(1);

    if (!gift) {
      res.status(404).json({ error: "Gift not found" });
      return;
    }

    res.json({ gift: await formatGiftAdmin(gift) });
  } catch (err) {
    req.log.error({ err }, "Admin update gift error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Group Gifts ----------

router.get("/admin/group-gifts", requireAdmin, async (req, res) => {
  try {
    const { status, page = "1", limit = "50" } = req.query as Record<string, string>;
    const pageN = Math.max(1, Number(page) || 1);
    const limitN = Math.min(200, Math.max(1, Number(limit) || 50));

    type UserRow = typeof usersTable.$inferSelect;
    type RestaurantRow = typeof restaurantsTable.$inferSelect;
    type ContribRow = typeof groupGiftContributionsTable.$inferSelect;

    const all = await db
      .select()
      .from(groupGiftsTable)
      .orderBy(desc(groupGiftsTable.createdAt));
    const filtered = status ? all.filter((g) => g.status === status) : all;
    const offset = (pageN - 1) * limitN;
    const paged = filtered.slice(offset, offset + limitN);

    const ids = paged.map((g) => g.id);
    const orgIds = [...new Set(paged.map((g) => g.organizerId))];
    const restIds = [...new Set(paged.map((g) => g.restaurantId))];

    const [orgs, rests, contribs] = (await Promise.all([
      orgIds.length
        ? db.select().from(usersTable).where(inArray(usersTable.id, orgIds))
        : Promise.resolve<UserRow[]>([]),
      restIds.length
        ? db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restIds))
        : Promise.resolve<RestaurantRow[]>([]),
      ids.length
        ? db
            .select()
            .from(groupGiftContributionsTable)
            .where(inArray(groupGiftContributionsTable.groupGiftId, ids))
        : Promise.resolve<ContribRow[]>([]),
    ])) as [UserRow[], RestaurantRow[], ContribRow[]];

    const orgMap: Record<string, UserRow> = Object.fromEntries(orgs.map((u) => [u.id, u]));
    const restMap: Record<string, RestaurantRow> = Object.fromEntries(rests.map((r) => [r.id, r]));
    // Some contributors may not appear in `orgs` (which is keyed off
    // organizerIds). Fetch their names too so the contributions list shows
    // proper attribution rather than just IDs.
    const extraContribIds = [...new Set(contribs.map((c) => c.contributorId))]
      .filter((id) => !orgMap[id]);
    const extraUsers = extraContribIds.length
      ? await db.select().from(usersTable).where(inArray(usersTable.id, extraContribIds))
      : [];
    const userMap: Record<string, UserRow> = { ...orgMap };
    for (const u of extraUsers) userMap[u.id] = u;

    const contribByPool: Record<string, ContribRow[]> = {};
    for (const c of contribs) {
      (contribByPool[c.groupGiftId] = contribByPool[c.groupGiftId] || []).push(c);
    }

    const groupGifts = paged.map((g) => {
      const list = (contribByPool[g.id] || []).filter((c) => c.status === "paid");
      return {
        id: g.id,
        organizerId: g.organizerId,
        organizerName: orgMap[g.organizerId]?.name ?? null,
        organizerPhone: orgMap[g.organizerId]?.phone ?? null,
        restaurantId: g.restaurantId,
        restaurantName: restMap[g.restaurantId]?.name ?? g.restaurantId,
        recipientPhone: g.recipientPhone,
        recipientName: g.recipientName,
        targetAmount: Number(g.targetAmount),
        collectedAmount: Number(g.collectedAmount),
        contributorCount: list.length,
        status: g.status,
        shareCode: g.shareCode,
        giftId: g.giftId,
        createdAt: g.createdAt.toISOString(),
        contributions: list.map((c) => ({
          id: c.id,
          contributorId: c.contributorId,
          contributorName: userMap[c.contributorId]?.name ?? null,
          amount: Number(c.amount),
          createdAt: c.createdAt.toISOString(),
        })),
      };
    });

    res.json({ groupGifts, total: filtered.length, page: pageN, limit: limitN });
  } catch (err) {
    req.log.error({ err }, "Admin list group gifts error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
