import { Router } from "express";
import { db } from "@workspace/db";
import { restaurantsTable, menuItemsTable, tabChecksTable } from "@workspace/db/schema";
import { eq, ilike, or, and, sql, isNotNull } from "drizzle-orm";
import { geocodeQuery, suggestLocations } from "../lib/geocoder";
import { decryptSecret } from "../lib/secret-encryption";

const router = Router();

function formatRestaurant(r: typeof restaurantsTable.$inferSelect, distanceMi?: number) {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    cuisineType: r.cuisineType,
    hours: r.hours,
    photos: r.photos || [],
    latitude: r.latitude ? Number(r.latitude) : null,
    longitude: r.longitude ? Number(r.longitude) : null,
    rating: r.rating ? Number(r.rating) : null,
    reviewCount: r.reviewCount,
    priceRange: r.priceRange,
    description: r.description,
    isPartner: r.isPartner,
    isFeatured: r.isFeatured,
    ...(distanceMi !== undefined ? { distanceMi: Math.round(distanceMi * 10) / 10 } : {}),
  };
}

function formatMenuItem(m: typeof menuItemsTable.$inferSelect) {
  return {
    id: m.id,
    restaurantId: m.restaurantId,
    name: m.name,
    description: m.description,
    price: Number(m.price),
    photo: m.photo,
    category: m.category,
    dietaryTags: m.dietaryTags || [],
    isActive: m.isActive,
    isPopular: m.isPopular,
  };
}

// ---------- Geocoding & Nearby ----------

router.get("/geocode", async (req, res) => {
  try {
    const q = String((req.query as any).q || "").trim();
    if (!q) {
      res.status(400).json({ error: "Query parameter 'q' is required" });
      return;
    }
    const result = await geocodeQuery(q);
    if (!result) {
      res.status(404).json({ error: "Could not find that location. Enter a US city or ZIP code." });
      return;
    }
    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Geocode error");
    res.status(500).json({ error: "Geocoding failed" });
  }
});

router.get("/geocode/suggest", async (req, res) => {
  try {
    const q = String((req.query as any).q || "").trim();
    if (!q || q.length < 2) {
      res.json({ suggestions: [] });
      return;
    }
    const limitRaw = Number((req.query as any).limit);
    const limit = isFinite(limitRaw) && limitRaw > 0 ? Math.min(10, Math.floor(limitRaw)) : 5;
    const suggestions = await suggestLocations(q, limit);
    res.json({ suggestions });
  } catch (err) {
    req.log.error({ err }, "Geocode suggest error");
    res.status(500).json({ error: "Suggestion lookup failed" });
  }
});

router.get("/restaurants/nearby", async (req, res) => {
  try {
    const lat = Number((req.query as any).lat);
    const lng = Number((req.query as any).lng);
    const radius = Number((req.query as any).radius ?? 25);
    const rawLimit = (req.query as any).limit;
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    if (!isFinite(lat) || !isFinite(lng)) {
      res.status(400).json({ error: "lat and lng are required numbers" });
      return;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: "lat must be -90..90 and lng must be -180..180" });
      return;
    }
    if (!isFinite(radius) || radius <= 0 || radius > 500) {
      res.status(400).json({ error: "radius must be a positive number up to 500 miles" });
      return;
    }
    if (!isFinite(limit) || limit <= 0 || !Number.isInteger(limit)) {
      res.status(400).json({ error: "limit must be a positive integer" });
      return;
    }
    const cappedLimit = Math.min(limit, 100);

    // Haversine formula in SQL — earth radius 3958.8 miles
    const distanceExpr = sql<number>`(
      3958.8 * acos(
        least(1, greatest(-1,
          cos(radians(${lat})) * cos(radians(${restaurantsTable.latitude}::float8)) *
          cos(radians(${restaurantsTable.longitude}::float8) - radians(${lng})) +
          sin(radians(${lat})) * sin(radians(${restaurantsTable.latitude}::float8))
        ))
      )
    )`;

    const rows = await db
      .select({ r: restaurantsTable, distanceMi: distanceExpr })
      .from(restaurantsTable)
      .where(
        and(
          isNotNull(restaurantsTable.latitude),
          isNotNull(restaurantsTable.longitude),
          eq(restaurantsTable.isActive, true),
          sql`${distanceExpr} <= ${radius}`,
        ),
      )
      .orderBy(distanceExpr)
      .limit(cappedLimit);

    res.json({
      restaurants: rows.map((row) => formatRestaurant(row.r, Number(row.distanceMi))),
      total: rows.length,
      center: { lat, lng },
      radius,
    });
  } catch (err) {
    req.log.error({ err }, "Nearby restaurants error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/restaurants/featured", async (req, res) => {
  try {
    const featured = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.isFeatured, true))
      .limit(10);

    res.json({ restaurants: featured.map(formatRestaurant), total: featured.length });
  } catch (err) {
    req.log.error({ err }, "Get featured restaurants error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/restaurants", async (req, res) => {
  try {
    const { city, zip, cuisine, q, limit = "20", offset = "0" } = req.query as Record<string, string>;

    let query = db.select().from(restaurantsTable);
    
    const conditions = [];
    if (city) conditions.push(ilike(restaurantsTable.city, `%${city}%`));
    if (zip) conditions.push(eq(restaurantsTable.zip, zip));
    if (cuisine) conditions.push(ilike(restaurantsTable.cuisineType, `%${cuisine}%`));
    if (q) {
      conditions.push(
        or(
          ilike(restaurantsTable.name, `%${q}%`),
          ilike(restaurantsTable.city, `%${q}%`),
          ilike(restaurantsTable.cuisineType, `%${q}%`)
        )
      );
    }

    const results = conditions.length > 0
      ? await query.where(and(...conditions)).limit(Number(limit)).offset(Number(offset))
      : await query.limit(Number(limit)).offset(Number(offset));

    res.json({ restaurants: results.map(formatRestaurant), total: results.length });
  } catch (err) {
    req.log.error({ err }, "List restaurants error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/restaurants/:id", async (req, res) => {
  try {
    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, req.params.id))
      .limit(1);

    if (!restaurant) {
      res.status(404).json({ error: "Restaurant not found" });
      return;
    }

    const menuItems = await db
      .select()
      .from(menuItemsTable)
      .where(and(eq(menuItemsTable.restaurantId, req.params.id), eq(menuItemsTable.isActive, true)));

    const categories = [...new Set(menuItems.map((m) => m.category))];

    res.json({
      restaurant: formatRestaurant(restaurant),
      menuCategories: categories,
      menuItems: menuItems.map(formatMenuItem),
    });
  } catch (err) {
    req.log.error({ err }, "Get restaurant error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/restaurants/:id/menu", async (req, res) => {
  try {
    const { category } = req.query as { category?: string };
    
    const conditions = [
      eq(menuItemsTable.restaurantId, req.params.id),
      eq(menuItemsTable.isActive, true),
    ];
    if (category) conditions.push(eq(menuItemsTable.category, category));

    const items = await db
      .select()
      .from(menuItemsTable)
      .where(and(...conditions));

    res.json({ items: items.map(formatMenuItem) });
  } catch (err) {
    req.log.error({ err }, "Get restaurant menu error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// ---------- Cover a Tab: check lookup ----------

router.get("/restaurants/:id/check/:checkNumber", async (req, res) => {
  try {
    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, req.params.id))
      .limit(1);

    if (!restaurant) {
      res.status(404).json({ error: "Restaurant not found" });
      return;
    }

    const checkNum = req.params.checkNumber.trim();

    // 1. Try live POS API if configured
    if (restaurant.posEnabled && restaurant.posType !== "none" && restaurant.posApiEndpoint) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        const posRes = await fetch(
          `${restaurant.posApiEndpoint.replace(/\/$/, "")}/checks/${encodeURIComponent(checkNum)}`,
          {
            headers: {
              Authorization: `Bearer ${restaurant.posApiKey ? decryptSecret(restaurant.posApiKey) : ""}`,
              Accept: "application/json",
            },
            signal: controller.signal,
          }
        );
        clearTimeout(timeout);

        if (posRes.ok) {
          const posData = await posRes.json();
          // Normalize POS response — expect items[], subtotal, tableNumber, serverName
          res.json({
            found: true,
            checkNumber: checkNum,
            tableNumber: posData.tableNumber || posData.table_number || posData.table || undefined,
            serverName: posData.serverName || posData.server_name || posData.server || undefined,
            items: (posData.items || posData.lineItems || []).map((i: any) => ({
              name: i.name || i.itemName || i.item_name,
              description: i.description || undefined,
              price: Number(i.price || i.unitPrice || i.unit_price || 0),
              quantity: Number(i.quantity || i.qty || 1),
            })),
            subtotal: Number(posData.subtotal || posData.total || 0),
            status: posData.status || "open",
          });
          return;
        }
      } catch (posErr) {
        req.log.warn({ posErr }, "POS API call failed, falling back to local lookup");
      }
    }

    // 2. Fall back to locally-pushed tab checks (webhook mode)
    const [check] = await db
      .select()
      .from(tabChecksTable)
      .where(
        and(
          eq(tabChecksTable.restaurantId, req.params.id),
          eq(tabChecksTable.checkNumber, checkNum)
        )
      )
      .limit(1);

    if (check && check.status === "open") {
      res.json({
        found: true,
        checkNumber: check.checkNumber,
        tableNumber: check.tableNumber || undefined,
        serverName: check.serverName || undefined,
        items: check.items as any[],
        subtotal: Number(check.subtotal),
        status: check.status,
      });
      return;
    }

    // 3. Not found
    res.json({ found: false, checkNumber: checkNum });
  } catch (err) {
    req.log.error({ err }, "Check lookup error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// Webhook endpoint: restaurants push open checks to Giftly
router.post("/restaurants/:id/checks", async (req, res) => {
  try {
    const [restaurant] = await db
      .select()
      .from(restaurantsTable)
      .where(eq(restaurantsTable.id, req.params.id))
      .limit(1);

    if (!restaurant) {
      res.status(404).json({ error: "Restaurant not found" });
      return;
    }

    // Validate webhook using posApiKey as shared secret (decrypt the stored key).
    const authHeader = req.headers.authorization;
    if (restaurant.posApiKey && authHeader !== `Bearer ${decryptSecret(restaurant.posApiKey)}`) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const { checkNumber, tableNumber, serverName, items, subtotal } = req.body;
    if (!checkNumber || !items || subtotal === undefined) {
      res.status(400).json({ error: "checkNumber, items, subtotal required" });
      return;
    }

    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000); // 4 hours

    // Upsert: update if same checkNumber exists for this restaurant
    const [existing] = await db
      .select()
      .from(tabChecksTable)
      .where(
        and(
          eq(tabChecksTable.restaurantId, req.params.id),
          eq(tabChecksTable.checkNumber, String(checkNumber))
        )
      )
      .limit(1);

    if (existing) {
      await db
        .update(tabChecksTable)
        .set({ items, subtotal: String(subtotal), tableNumber, serverName, status: "open", expiresAt, updatedAt: new Date() })
        .where(eq(tabChecksTable.id, existing.id));
    } else {
      await db.insert(tabChecksTable).values({
        id,
        restaurantId: req.params.id,
        checkNumber: String(checkNumber),
        tableNumber,
        serverName,
        items,
        subtotal: String(subtotal),
        status: "open",
        expiresAt,
      });
    }

    res.status(201).json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Push check webhook error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/menu-items/:id", async (req, res) => {
  try {
    const [item] = await db
      .select()
      .from(menuItemsTable)
      .where(eq(menuItemsTable.id, req.params.id))
      .limit(1);

    if (!item) {
      res.status(404).json({ error: "Menu item not found" });
      return;
    }

    res.json(formatMenuItem(item));
  } catch (err) {
    req.log.error({ err }, "Get menu item error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
