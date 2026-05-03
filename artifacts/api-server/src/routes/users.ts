import { Router } from "express";
import { Readable } from "stream";
import { db } from "@workspace/db";
import {
  usersTable,
  userFavoriteRestaurantsTable,
  userFavoriteMenuItemsTable,
  restaurantsTable,
  menuItemsTable,
  giftsTable,
  authTokensTable,
} from "@workspace/db/schema";
import { and, eq, inArray, desc } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../lib/auth";
import { sendSms, isE164 } from "../lib/sms";
import { ObjectStorageService, ObjectNotFoundError } from "../lib/objectStorage";

const objectStorage = new ObjectStorageService();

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
    shareLocation: user.shareLocation !== false,
    shareDietary: user.shareDietary !== false,
    shareAllergies: user.shareAllergies !== false,
    shareFavorites: user.shareFavorites !== false,
    shareBirthday: user.shareBirthday === true,
    shareGiftHistory: user.shareGiftHistory === true,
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
  shareLocation: z.boolean().optional(),
  shareDietary: z.boolean().optional(),
  shareAllergies: z.boolean().optional(),
  shareFavorites: z.boolean().optional(),
  shareBirthday: z.boolean().optional(),
  shareGiftHistory: z.boolean().optional(),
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

// ---- Profile photo upload ----
// Mirrors the gifts thank-you upload pattern: hand the client a presigned PUT
// URL plus the normalised /objects/... path it should later send back as
// `profilePhoto` on PATCH /users/me.
router.post("/users/me/photo-upload-url", requireAuth, async (req, res) => {
  try {
    const uploadURL = await objectStorage.getObjectEntityUploadURL();
    const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
    res.json({ uploadURL, objectPath });
  } catch (err) {
    req.log.error({ err }, "Profile photo upload URL error");
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

// Streams the signed-in user's profile photo. Accepts ?token=... so the
// mobile <Image> component (which can't attach an Authorization header
// reliably across platforms) can render it directly via this URL.
router.get("/users/me/photo", async (req, res) => {
  try {
    const header = req.headers.authorization as string | undefined;
    let token: string | null = null;
    if (header && header.startsWith("Bearer ")) token = header.slice(7);
    else if (typeof req.query.token === "string") token = req.query.token;
    if (!token) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const [authToken] = await db
      .select()
      .from(authTokensTable)
      .where(eq(authTokensTable.token, token))
      .limit(1);
    if (!authToken || authToken.expiresAt < new Date()) {
      res.status(401).json({ error: "Token expired or invalid" });
      return;
    }
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, authToken.userId))
      .limit(1);
    if (!user || !user.profilePhoto) {
      res.status(404).json({ error: "No profile photo" });
      return;
    }
    const file = await objectStorage.getObjectEntityFile(user.profilePhoto);
    const response = await objectStorage.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err }, "Profile photo serve error");
    res.status(500).json({ error: "Internal server error" });
  }
});

// Streams another Giftly user's profile photo. Used by the contacts picker
// and recent-recipients list to render real friend photos instead of initials.
// Auth required (Bearer or ?token=) so this isn't a fully public endpoint —
// only signed-in Giftly users can view another member's avatar. Visibility
// follows the same contract as the public profile lookup: when the target
// has hidden their profile (favoritesVisible=false) we 404, matching the
// "profile hidden from gift-givers" behavior.
router.get("/users/:id/photo", async (req, res) => {
  try {
    const header = req.headers.authorization as string | undefined;
    let token: string | null = null;
    if (header && header.startsWith("Bearer ")) token = header.slice(7);
    else if (typeof req.query.token === "string") token = req.query.token;
    if (!token) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const [authToken] = await db
      .select()
      .from(authTokensTable)
      .where(eq(authTokensTable.token, token))
      .limit(1);
    if (!authToken || authToken.expiresAt < new Date()) {
      res.status(401).json({ error: "Token expired or invalid" });
      return;
    }
    const targetId = String(req.params.id);
    const [target] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, targetId))
      .limit(1);
    if (!target || !target.profilePhoto) {
      res.status(404).json({ error: "No profile photo" });
      return;
    }
    // Honor the recipient's "Profile hidden" master switch — but always allow
    // a user to fetch their own photo regardless of that flag.
    if (target.id !== authToken.userId && target.favoritesVisible === false) {
      res.status(404).json({ error: "No profile photo" });
      return;
    }
    const file = await objectStorage.getObjectEntityFile(target.profilePhoto);
    const response = await objectStorage.downloadObject(file);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    if (err instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Object not found" });
      return;
    }
    req.log.error({ err }, "User photo serve error");
    res.status(500).json({ error: "Internal server error" });
  }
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

  // Master switch is ON — honor each per-category flag individually so the
  // recipient's "Custom" choices in Privacy & Sharing show through to the gifter.
  const shareLocation = target.shareLocation !== false;
  const shareDietary = target.shareDietary !== false;
  const shareAllergies = target.shareAllergies !== false;
  const shareFavorites = target.shareFavorites !== false;
  const shareBirthday = target.shareBirthday === true;
  const shareGiftHistory = target.shareGiftHistory === true;

  const [favRestRows, favItemRows] = shareFavorites
    ? await Promise.all([
        db.select({ restaurantId: userFavoriteRestaurantsTable.restaurantId })
          .from(userFavoriteRestaurantsTable)
          .where(eq(userFavoriteRestaurantsTable.userId, target.id)),
        db.select({ menuItemId: userFavoriteMenuItemsTable.menuItemId })
          .from(userFavoriteMenuItemsTable)
          .where(eq(userFavoriteMenuItemsTable.userId, target.id)),
      ])
    : [[] as { restaurantId: string }[], [] as { menuItemId: string }[]];

  const restaurantIds = favRestRows.map((r: { restaurantId: string }) => r.restaurantId);
  const menuItemIds = favItemRows.map((r: { menuItemId: string }) => r.menuItemId);

  const restaurants: RestaurantRow[] = restaurantIds.length
    ? await db.select().from(restaurantsTable).where(inArray(restaurantsTable.id, restaurantIds))
    : [];
  const menuItems: MenuItemRow[] = menuItemIds.length
    ? await db.select().from(menuItemsTable).where(inArray(menuItemsTable.id, menuItemIds))
    : [];

  // Lightweight gift-history summary: how many gifts the recipient has
  // accepted (paid or redeemed) — gives the gifter a sense of activity
  // without exposing senders, amounts, or specific gift contents.
  let giftsReceived = 0;
  if (shareGiftHistory) {
    const received = await db
      .select({ id: giftsTable.id })
      .from(giftsTable)
      .where(and(
        eq(giftsTable.recipientId, target.id),
        inArray(giftsTable.status, ["paid", "redeemed"]),
      ));
    giftsReceived = received.length;
  }

  // Birthday is exposed as MM-DD only when shared, so gift-givers can see the
  // date for occasion-based gifting without learning the recipient's birth year.
  const birthdayMmDd =
    shareBirthday && target.birthday
      ? String(target.birthday).slice(5, 10) // "YYYY-MM-DD" -> "MM-DD"
      : null;

  res.json({
    exists: true,
    sharingEnabled: true,
    name: target.name,
    city: shareLocation ? target.city : null,
    country: shareLocation ? target.country : null,
    dietaryPreferences: shareDietary ? (target.dietaryPreferences || []) : [],
    allergies: shareAllergies ? (target.allergies || []) : [],
    birthday: birthdayMmDd,
    giftsReceived: shareGiftHistory ? giftsReceived : null,
    favoriteRestaurants: shareFavorites
      ? restaurants.map((r: RestaurantRow) => ({
          id: r.id,
          name: r.name,
          cuisineType: r.cuisineType,
          city: r.city,
          photos: r.photos,
          priceRange: r.priceRange,
        }))
      : [],
    favoriteMenuItems: shareFavorites
      ? menuItems.map((m: MenuItemRow) => ({
          id: m.id,
          name: m.name,
          restaurantId: m.restaurantId,
          price: Number(m.price),
          photo: m.photo,
          category: m.category,
        }))
      : [],
  });
});

// ---- Recent recipients ----
// Returns the last ~5 distinct people the current user has gifted/covered tabs
// for, newest first. Used by the contacts picker to surface a "Recent" section
// at the top so repeat gifting is one tap. Includes recipients who aren't in
// the device address book and aren't yet on Giftly — names come from the
// stored recipient name on the gift, falling back to the matched user record.
router.get("/users/me/recent-recipients", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const RECENT_LIMIT = 5;
  // Pull a generous slice of recent gifts so we still hit ~5 distinct phones
  // even if the user has repeatedly gifted the same person.
  const rows = await db
    .select({
      recipientPhone: giftsTable.recipientPhone,
      recipientName: giftsTable.recipientName,
      recipientId: giftsTable.recipientId,
      createdAt: giftsTable.createdAt,
    })
    .from(giftsTable)
    // Exclude `pending` (unpaid/abandoned) gifts — those don't represent
    // someone the user actually sent to, just an in-progress checkout.
    .where(and(eq(giftsTable.senderId, user.id), inArray(giftsTable.status, ["paid", "redeemed", "expired"])))
    .orderBy(desc(giftsTable.createdAt))
    .limit(50);

  const seen = new Set<string>();
  const ordered: typeof rows = [];
  for (const r of rows) {
    if (!r.recipientPhone) continue;
    if (seen.has(r.recipientPhone)) continue;
    seen.add(r.recipientPhone);
    ordered.push(r);
    if (ordered.length >= RECENT_LIMIT) break;
  }

  if (ordered.length === 0) {
    res.json({ recipients: [] });
    return;
  }

  // Look up matching Giftly users for any of these phones (or recipientIds) so
  // we can return up-to-date names/photos and a giftlyUserId for the badge.
  const phones = ordered.map((r) => r.recipientPhone);
  const ids = ordered.map((r) => r.recipientId).filter((v): v is string => !!v);
  const [matchByPhone, matchById] = await Promise.all([
    db
      .select({
        id: usersTable.id,
        phone: usersTable.phone,
        name: usersTable.name,
        profilePhoto: usersTable.profilePhoto,
      })
      .from(usersTable)
      .where(inArray(usersTable.phone, phones)),
    ids.length
      ? db
          .select({
            id: usersTable.id,
            phone: usersTable.phone,
            name: usersTable.name,
            profilePhoto: usersTable.profilePhoto,
          })
          .from(usersTable)
          .where(inArray(usersTable.id, ids))
      : Promise.resolve([] as { id: string; phone: string; name: string; profilePhoto: string | null }[]),
  ]);

  const byPhone = new Map(matchByPhone.map((u) => [u.phone, u]));
  const byId = new Map(matchById.map((u) => [u.id, u]));

  res.json({
    recipients: ordered.map((r) => {
      const matched =
        (r.recipientId && byId.get(r.recipientId)) ||
        byPhone.get(r.recipientPhone) ||
        null;
      return {
        phone: r.recipientPhone,
        name: r.recipientName || matched?.name || "",
        giftlyUserId: matched?.id || null,
        giftlyPhoto: matched?.profilePhoto || null,
        lastGiftedAt: r.createdAt.toISOString(),
      };
    }),
  });
});

// ---- Invite a non-Giftly contact via SMS ----
// Triggered from the contacts picker "Invite" affordance. Sends a single
// friendly SMS with the app download link. We never persist the invite — it's
// a fire-and-forget side action so the sender can keep gifting if they want.
const inviteSchema = z.object({
  phone: z.string().min(8).max(20),
  name: z.string().trim().max(120).optional(),
});

router.post("/users/invite", requireAuth, async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }
  const phone = parsed.data.phone.trim();
  if (!isE164(phone)) {
    res.status(400).json({ error: "Phone must be E.164 (e.g. +15551234567)" });
    return;
  }
  const sender = getReqUser(req);
  const senderName = sender.name?.trim() || "A friend";
  const downloadUrl = process.env.GIFTLY_DOWNLOAD_URL || "https://giftly.app/download";
  const body = `${senderName} invited you to Giftly — send & receive restaurant gifts in seconds. Download: ${downloadUrl}`;

  const result = await sendSms(phone, body, req.log);
  // Treat dry-run (Twilio not configured / disabled in dev) as a successful
  // invite from the client's perspective so the UX is consistent across envs.
  const dryRun =
    !result.sent &&
    (result.reason === "twilio_not_configured" || result.reason === "twilio_disabled");
  if (!result.sent && !dryRun) {
    res.status(502).json({ error: "Failed to send invite", reason: result.reason });
    return;
  }
  res.json({ sent: true, dryRun });
});

export default router;
