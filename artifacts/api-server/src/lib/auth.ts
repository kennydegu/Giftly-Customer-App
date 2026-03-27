import { db } from "@workspace/db";
import { authTokensTable, usersTable } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

export function generateToken(): string {
  return generateId() + generateId() + generateId();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const token = authHeader.slice(7);
  
  try {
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
    
    if (!user) {
      res.status(401).json({ error: "User not found" });
      return;
    }
    
    (req as any).user = user;
    next();
  } catch (err) {
    req.log.error({ err }, "Auth middleware error");
    res.status(500).json({ error: "Internal server error" });
  }
}
