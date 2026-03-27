import { Router } from "express";
import { db } from "@workspace/db";
import { restaurantsTable, menuItemsTable } from "@workspace/db/schema";
import { eq, ilike, or, and } from "drizzle-orm";

const router = Router();

function formatRestaurant(r: typeof restaurantsTable.$inferSelect) {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    zip: r.zip,
    cuisineType: r.cuisineType,
    hours: r.hours,
    photos: r.photos || [],
    rating: r.rating ? Number(r.rating) : null,
    reviewCount: r.reviewCount,
    priceRange: r.priceRange,
    description: r.description,
    isPartner: r.isPartner,
    isFeatured: r.isFeatured,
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
