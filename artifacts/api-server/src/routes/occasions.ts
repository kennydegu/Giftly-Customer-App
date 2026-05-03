import { Router } from "express";
import { db } from "@workspace/db";
import { restaurantsTable, menuItemsTable } from "@workspace/db/schema";
import { and, eq, ilike, or, sql, inArray, isNotNull, desc, asc } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

type OccasionSpec = {
  slug: string;
  label: string;
  categories: string[];
  keywords: string[];
  dietaryTags: string[];
  preferredPriceTiers: string[] | null;
  popularOnly: boolean;
};

const OCCASIONS: Record<string, OccasionSpec> = {
  birthday: {
    slug: "birthday",
    label: "Birthday",
    categories: ["Desserts", "Dessert", "Sweets", "Bakery"],
    keywords: [
      "cake", "brownie", "ice cream", "sundae", "chocolate",
      "cookie", "cupcake", "pie", "donut", "tiramisu", "cheesecake",
      "gelato", "macaron", "candy", "sweet",
    ],
    dietaryTags: ["sweet", "dessert"],
    preferredPriceTiers: null,
    popularOnly: false,
  },
  anniversary: {
    slug: "anniversary",
    label: "Anniversary",
    categories: ["Drinks", "Beverages", "Wine", "Bar", "Cocktails"],
    keywords: [
      "champagne", "prosecco", "sparkling", "wine", "rosé", "rose wine",
      "cocktail", "bottle", "bordeaux", "chardonnay", "cabernet",
      "pinot", "sake",
    ],
    dietaryTags: ["alcoholic"],
    preferredPriceTiers: ["$$$", "$$$$"],
    popularOnly: false,
  },
  congrats: {
    slug: "congrats",
    label: "Congrats",
    categories: ["Mains", "Entrees", "Entrée", "Steaks", "Specialties", "Chef's Specials"],
    keywords: [
      "steak", "ribeye", "filet", "lobster", "wagyu", "tasting",
      "prime", "truffle", "caviar", "tomahawk", "porterhouse",
      "celebration",
    ],
    dietaryTags: [],
    preferredPriceTiers: ["$$$", "$$$$"],
    popularOnly: false,
  },
  "thank-you": {
    slug: "thank-you",
    label: "Thank You",
    categories: ["Coffee", "Beverages", "Drinks", "Bakery", "Pastries", "Tea"],
    keywords: [
      "coffee", "latte", "espresso", "cappuccino", "mocha",
      "tea", "matcha", "chai", "pastry", "croissant", "muffin",
      "scone", "danish", "biscotti",
    ],
    dietaryTags: [],
    preferredPriceTiers: null,
    popularOnly: false,
  },
  "just-because": {
    slug: "just-because",
    label: "Just Because",
    categories: [],
    keywords: [],
    dietaryTags: [],
    preferredPriceTiers: null,
    popularOnly: true,
  },
};

const KNOWN_SLUGS = Object.keys(OCCASIONS);

function formatRestaurant(r: typeof restaurantsTable.$inferSelect, distanceMi?: number) {
  return {
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    cuisineType: r.cuisineType,
    photos: r.photos || [],
    latitude: r.latitude ? Number(r.latitude) : null,
    longitude: r.longitude ? Number(r.longitude) : null,
    rating: r.rating ? Number(r.rating) : null,
    reviewCount: r.reviewCount,
    priceRange: r.priceRange,
    description: r.description,
    ...(distanceMi !== undefined ? { distanceMi: Math.round(distanceMi * 10) / 10 } : {}),
  };
}

function formatItem(
  m: typeof menuItemsTable.$inferSelect,
  r: typeof restaurantsTable.$inferSelect,
) {
  return {
    id: m.id,
    name: m.name,
    description: m.description,
    price: Number(m.price),
    photo: m.photo,
    category: m.category,
    dietaryTags: m.dietaryTags || [],
    isPopular: m.isPopular,
    restaurant: {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisineType: r.cuisineType,
      rating: r.rating ? Number(r.rating) : null,
      priceRange: r.priceRange,
      photos: r.photos || [],
    },
  };
}

router.get("/occasions/:occasion/recommendations", requireAuth, async (req, res) => {
  try {
    const slug = String(req.params.occasion || "").toLowerCase();
    const spec = OCCASIONS[slug];
    if (!spec) {
      res.status(400).json({ error: `Unknown occasion. Expected one of: ${KNOWN_SLUGS.join(", ")}` });
      return;
    }

    const query = req.query as { lat?: string; lng?: string; radius?: string };
    const latRaw = query.lat;
    const lngRaw = query.lng;
    const radiusRaw = query.radius;
    if ((latRaw === undefined) !== (lngRaw === undefined)) {
      res.status(400).json({ error: "lat and lng must be provided together" });
      return;
    }
    const hasLatLng = latRaw !== undefined && lngRaw !== undefined;
    const lat = hasLatLng ? Number(latRaw) : null;
    const lng = hasLatLng ? Number(lngRaw) : null;
    const radius = radiusRaw === undefined ? 25 : Number(radiusRaw);

    if (hasLatLng) {
      if (!isFinite(lat!) || !isFinite(lng!)) {
        res.status(400).json({ error: "lat and lng must be numbers" });
        return;
      }
      if (lat! < -90 || lat! > 90 || lng! < -180 || lng! > 180) {
        res.status(400).json({ error: "lat/lng out of range" });
        return;
      }
      if (!isFinite(radius) || radius <= 0 || radius > 500) {
        res.status(400).json({ error: "radius must be 0..500 miles" });
        return;
      }
    }

    // Distance expression — only used when lat/lng provided.
    const distanceExpr = hasLatLng
      ? sql<number>`(
          3958.8 * acos(
            least(1, greatest(-1,
              cos(radians(${lat})) * cos(radians(${restaurantsTable.latitude}::float8)) *
              cos(radians(${restaurantsTable.longitude}::float8) - radians(${lng})) +
              sin(radians(${lat})) * sin(radians(${restaurantsTable.latitude}::float8))
            ))
          )
        )`
      : null;

    // Build the "matches occasion" predicate on a menu item row. For
    // just-because we don't filter on keywords/categories — we surface
    // popular items across the catalogue. For every other occasion we
    // OR together category match, name/description ILIKE, and dietary
    // tag overlap.
    const matchExprs = [];
    if (spec.categories.length > 0) {
      matchExprs.push(inArray(menuItemsTable.category, spec.categories));
      // Also match case-insensitively for the singular forms (Dessert vs Desserts).
      for (const c of spec.categories) {
        matchExprs.push(ilike(menuItemsTable.category, c));
      }
    }
    for (const kw of spec.keywords) {
      matchExprs.push(ilike(menuItemsTable.name, `%${kw}%`));
      matchExprs.push(ilike(menuItemsTable.description, `%${kw}%`));
    }
    if (spec.dietaryTags.length > 0) {
      // PostgreSQL array overlap: dietary_tags && ARRAY['sweet','dessert']
      matchExprs.push(
        sql`${menuItemsTable.dietaryTags} && ARRAY[${sql.join(
          spec.dietaryTags.map((t) => sql`${t}`),
          sql`, `,
        )}]::text[]`,
      );
    }

    const matchPredicate = matchExprs.length > 0 ? or(...matchExprs) : undefined;

    const baseConds = [eq(menuItemsTable.isActive, true), eq(restaurantsTable.isActive, true)];
    if (spec.popularOnly) baseConds.push(eq(menuItemsTable.isPopular, true));
    if (matchPredicate) baseConds.push(matchPredicate);
    if (hasLatLng) {
      baseConds.push(isNotNull(restaurantsTable.latitude));
      baseConds.push(isNotNull(restaurantsTable.longitude));
      baseConds.push(sql`${distanceExpr} <= ${radius}`);
    }

    // ---- Section A: top matching menu items ----
    const itemRows = await db
      .select({ m: menuItemsTable, r: restaurantsTable })
      .from(menuItemsTable)
      .innerJoin(restaurantsTable, eq(menuItemsTable.restaurantId, restaurantsTable.id))
      .where(and(...baseConds))
      .orderBy(
        desc(menuItemsTable.isPopular),
        desc(restaurantsTable.rating),
        asc(menuItemsTable.sortOrder),
      )
      .limit(10);

    const items = itemRows.map((row) => formatItem(row.m, row.r));

    // ---- Section B: top restaurants that have at least one matching item ----
    const restaurantConds = [eq(restaurantsTable.isActive, true)];
    if (hasLatLng) {
      restaurantConds.push(isNotNull(restaurantsTable.latitude));
      restaurantConds.push(isNotNull(restaurantsTable.longitude));
      restaurantConds.push(sql`${distanceExpr} <= ${radius}`);
    }
    // Only include restaurants that have at least one matching active menu item
    // (or, for just-because, at least one popular active item).
    const itemSubConds = [
      eq(menuItemsTable.restaurantId, restaurantsTable.id),
      eq(menuItemsTable.isActive, true),
    ];
    if (spec.popularOnly) itemSubConds.push(eq(menuItemsTable.isPopular, true));
    if (matchPredicate) itemSubConds.push(matchPredicate);
    restaurantConds.push(
      sql`EXISTS (
        SELECT 1 FROM ${menuItemsTable}
        WHERE ${and(...itemSubConds)}
      )`,
    );

    // Optional bias toward higher price tiers for premium occasions: keep
    // them in results but rank them higher.
    const priceBoost = spec.preferredPriceTiers && spec.preferredPriceTiers.length > 0
      ? sql<number>`CASE WHEN ${restaurantsTable.priceRange} IN (${sql.join(
          spec.preferredPriceTiers.map((t) => sql`${t}`),
          sql`, `,
        )}) THEN 1 ELSE 0 END`
      : sql<number>`0`;

    const restaurants = distanceExpr
      ? (
          await db
            .select({ r: restaurantsTable, priceBoost, distanceMi: distanceExpr })
            .from(restaurantsTable)
            .where(and(...restaurantConds))
            .orderBy(desc(priceBoost), desc(restaurantsTable.rating), asc(distanceExpr))
            .limit(10)
        ).map((row) => formatRestaurant(row.r, Number(row.distanceMi)))
      : (
          await db
            .select({ r: restaurantsTable, priceBoost })
            .from(restaurantsTable)
            .where(and(...restaurantConds))
            .orderBy(desc(priceBoost), desc(restaurantsTable.rating))
            .limit(10)
        ).map((row) => formatRestaurant(row.r));

    res.json({
      occasion: { slug: spec.slug, label: spec.label },
      items,
      restaurants,
      ...(hasLatLng ? { center: { lat, lng }, radius } : {}),
    });
  } catch (err) {
    req.log.error({ err }, "Occasion recommendations error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
