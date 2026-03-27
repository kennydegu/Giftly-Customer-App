import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router = Router();

router.get("/users/me", requireAuth, async (req, res) => {
  const user = (req as any).user;
  res.json({
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    profilePhoto: user.profilePhoto,
    giftBalance: Number(user.giftBalance) || 0,
    createdAt: user.createdAt,
  });
});

router.patch("/users/me", requireAuth, async (req, res) => {
  const user = (req as any).user;
  const { name, email, profilePhoto } = req.body;

  const updates: any = { updatedAt: new Date() };
  if (name !== undefined) updates.name = name;
  if (email !== undefined) updates.email = email;
  if (profilePhoto !== undefined) updates.profilePhoto = profilePhoto;

  await db.update(usersTable).set(updates).where(eq(usersTable.id, user.id));

  const [updated] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);

  res.json({
    id: updated.id,
    name: updated.name,
    phone: updated.phone,
    email: updated.email,
    profilePhoto: updated.profilePhoto,
    giftBalance: Number(updated.giftBalance) || 0,
    createdAt: updated.createdAt,
  });
});

export default router;
