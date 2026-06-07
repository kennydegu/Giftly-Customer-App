import { db } from "@workspace/db";
import { authTokensTable, usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

// Collision-resistant random id for DB primary keys. Replaces the previous
// `Date.now()+Math.random()` scheme, which was both predictable and weak.
export function generateId(): string {
  return randomUUID();
}

// Opaque session token handed to the client exactly once at login. 256 bits of
// CSPRNG entropy — must never be derived from `Math.random()`.
export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

// We never store the raw bearer token; only its SHA-256 hash lives in the DB,
// so a database leak can't be replayed as live sessions. The same helper is
// used to hash OTP codes at rest. Lookups hash the incoming value and compare.
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
// Sessions use a 30-day *sliding* (inactivity) window rather than the previous
// 90-day absolute expiry: each authenticated request bumps the expiry, so
// active users are never logged out, while a session unused for 30 days goes
// stale. This both tightens security (abandoned tokens die) and improves UX
// (active users no longer get kicked at a hard 90-day boundary).
export const SESSION_TTL_MS = 30 * ONE_DAY_MS;

/** Expiry timestamp for a freshly issued or refreshed session token. */
export function sessionExpiry(from: number = Date.now()): Date {
  return new Date(from + SESSION_TTL_MS);
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const token = authHeader.slice(7);

  try {
    const now = Date.now();
    const [authToken] = await db
      .select()
      .from(authTokensTable)
      .where(eq(authTokensTable.token, hashToken(token)))
      .limit(1);

    if (!authToken || authToken.expiresAt.getTime() < now) {
      res.status(401).json({ error: "Token expired or invalid" });
      return;
    }

    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, authToken.userId))
      .limit(1);

    if (!user) {
      res.status(401).json({ error: "User not found" });
      return;
    }

    // Sliding-window refresh: extend the session on use, but only when the
    // expiry has drifted more than a day from a full TTL — so we write at most
    // ~once/day per token instead of on every request.
    if (authToken.expiresAt.getTime() - now < SESSION_TTL_MS - ONE_DAY_MS) {
      try {
        await db
          .update(authTokensTable)
          .set({ expiresAt: sessionExpiry(now) })
          .where(eq(authTokensTable.id, authToken.id));
      } catch (e) {
        req.log.warn({ e }, "session sliding-extend failed (non-fatal)");
      }
    }

    (req as any).user = user;
    next();
  } catch (err) {
    req.log.error({ err }, "Auth middleware error");
    res.status(500).json({ error: "Internal server error" });
  }
}
