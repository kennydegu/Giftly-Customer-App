import { Router } from "express";
import { db } from "@workspace/db";
import {
  usersTable,
  userFavoriteMenuItemsTable,
  menuItemsTable,
} from "@workspace/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

type MenuItemRow = typeof menuItemsTable.$inferSelect;

function normalize(s: string): string {
  return s.toLowerCase().trim().replace(/[_\s]+/g, "-");
}

// For an allergy like "peanuts" or "nuts", produce the set of "*-free" tags
// that would certify a menu item as safe. We accept both the singular and
// plural forms ("nut-free" and "nuts-free") because dietary tag conventions
// vary across menus.
function safeTagsForAllergy(allergy: string): string[] {
  const a = normalize(allergy);
  const root = a.endsWith("s") ? a.slice(0, -1) : a;
  return Array.from(new Set([`${a}-free`, `${root}-free`]));
}

function itemIsAllergySafe(item: MenuItemRow, allergies: string[]): boolean {
  if (!allergies.length) return true;
  const tags = (item.dietaryTags || []).map(normalize);
  // Strict: every allergen the recipient listed must be explicitly cleared
  // by a matching "*-free" tag on the item. If the menu data isn't tagged
  // we'd rather skip recommending than risk a harmful suggestion.
  return allergies.every((a) =>
    safeTagsForAllergy(a).some((safe) => tags.includes(safe))
  );
}

function scoreItem(
  item: MenuItemRow,
  dietary: string[],
  favoriteIds: Set<string>,
): { score: number; matchedTags: string[]; isFavorite: boolean } {
  const tags = (item.dietaryTags || []).map(normalize);
  const matchedTags: string[] = [];
  for (const d of dietary) {
    const dn = normalize(d);
    if (tags.includes(dn)) matchedTags.push(dn);
  }
  const isFavorite = favoriteIds.has(item.id);
  const score = matchedTags.length * 2 + (isFavorite ? 3 : 0);
  return { score, matchedTags, isFavorite };
}

router.get("/recommendations", requireAuth, async (req, res) => {
  try {
    const phone = String(req.query.phone || "").trim();
    const restaurantId = String(req.query.restaurantId || "").trim();
    if (!phone.startsWith("+") || phone.length < 8) {
      res.status(400).json({ error: "Invalid phone format (E.164 expected)" });
      return;
    }
    if (!restaurantId) {
      res.status(400).json({ error: "restaurantId required" });
      return;
    }

    const [target] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.phone, phone))
      .limit(1);

    // No recipient, master switch off, or all per-category share flags off
    // → nothing safely shareable, so no recommendation.
    if (!target || target.favoritesVisible === false) {
      res.json({ item: null, reasons: null });
      return;
    }

    const shareDietary = target.shareDietary !== false;
    const shareAllergies = target.shareAllergies !== false;
    const shareFavorites = target.shareFavorites !== false;

    const dietary = shareDietary ? (target.dietaryPreferences || []) : [];
    const allergies = shareAllergies ? (target.allergies || []) : [];

    const favRows = shareFavorites
      ? await db
          .select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
          .from(userFavoriteMenuItemsTable)
          .where(eq(userFavoriteMenuItemsTable.userId, target.id))
      : [];
    const favoriteIds = new Set(favRows.map((r) => r.menuItemId));

    if (dietary.length === 0 && favoriteIds.size === 0 && allergies.length === 0) {
      res.json({ item: null, reasons: null });
      return;
    }

    const items: MenuItemRow[] = await db
      .select()
      .from(menuItemsTable)
      .where(and(eq(menuItemsTable.restaurantId, restaurantId), eq(menuItemsTable.isActive, true)));

    const safe = items.filter((i) => itemIsAllergySafe(i, allergies));
    if (safe.length === 0) {
      res.json({ item: null, reasons: null });
      return;
    }

    let best: { item: MenuItemRow; score: number; matchedTags: string[]; isFavorite: boolean } | null = null;
    for (const it of safe) {
      const s = scoreItem(it, dietary, favoriteIds);
      if (s.score <= 0) continue;
      if (!best || s.score > best.score) best = { item: it, ...s };
    }

    if (!best) {
      res.json({ item: null, reasons: null });
      return;
    }

    res.json({
      item: {
        id: best.item.id,
        name: best.item.name,
        price: Number(best.item.price),
        photo: best.item.photo,
        category: best.item.category,
        dietaryTags: best.item.dietaryTags || [],
        restaurantId: best.item.restaurantId,
      },
      reasons: {
        matchedTags: best.matchedTags,
        isFavorite: best.isFavorite,
        recipientName: target.name || null,
      },
    });
  } catch (err) {
    req.log.error({ err }, "Recommendation lookup error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
