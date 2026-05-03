import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAuth } from "../lib/auth";
import {
  PREF_KEYS,
  prefsToColumnUpdates,
  userToPrefs,
} from "../lib/notification-prefs";

const router = Router();

type UserRow = typeof usersTable.$inferSelect;
function getReqUser(req: import("express").Request): UserRow {
  return (req as unknown as { user: UserRow }).user;
}

// Build a Zod schema with one optional boolean per known preference key. Any
// unknown keys in the body are ignored (rather than rejected) so older clients
// that don't send some keys still succeed cleanly.
const prefsShape: Record<string, z.ZodOptional<z.ZodBoolean>> = {};
for (const k of PREF_KEYS) prefsShape[k] = z.boolean().optional();
const updateSchema = z.object(prefsShape);

router.get("/users/me/notification-preferences", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  res.json(userToPrefs(user));
});

router.patch("/users/me/notification-preferences", requireAuth, async (req, res) => {
  const user = getReqUser(req);
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.issues });
    return;
  }
  const updates = prefsToColumnUpdates(parsed.data);
  if (Object.keys(updates).length > 0) {
    await db
      .update(usersTable)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(usersTable.id, user.id));
  }
  const [updated] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, user.id))
    .limit(1);
  res.json(userToPrefs(updated));
});

export default router;
