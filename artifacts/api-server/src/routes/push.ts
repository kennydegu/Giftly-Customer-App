import { Router } from "express";
import { db } from "@workspace/db";
import { pushTokensTable } from "@workspace/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

router.post("/push-tokens", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const { token, platform } = req.body || {};

    if (!token || typeof token !== "string") {
      res.status(400).json({ error: "token is required" });
      return;
    }
    if (!/^Expo(?:nent)?PushToken\[[^\]]+\]$/.test(token)) {
      res.status(400).json({ error: "Invalid Expo push token format" });
      return;
    }

    // Upsert: if this token already exists for this user, just touch updatedAt.
    // If it exists for a different user (device shared), reassign it.
    const existing = await db
      .select()
      .from(pushTokensTable)
      .where(eq(pushTokensTable.token, token))
      .limit(1);

    if (existing.length) {
      await db
        .update(pushTokensTable)
        .set({ userId: user.id, platform: platform || existing[0].platform, updatedAt: new Date() })
        .where(eq(pushTokensTable.token, token));
    } else {
      await db.insert(pushTokensTable).values({
        id: generateId(),
        userId: user.id,
        token,
        platform: platform || null,
      });
    }

    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Register push token error");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/push-tokens", requireAuth, async (req, res) => {
  try {
    const user = (req as any).user;
    const { token } = req.body || {};
    if (!token || typeof token !== "string") {
      res.status(400).json({ error: "token is required" });
      return;
    }
    await db
      .delete(pushTokensTable)
      .where(and(eq(pushTokensTable.token, token), eq(pushTokensTable.userId, user.id)));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Delete push token error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
