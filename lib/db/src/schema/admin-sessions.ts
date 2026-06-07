import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Admin dashboard sessions. Mirrors `authTokensTable` (see ./gifts.ts) but has
// no userId — admin auth is a single shared ADMIN_SECRET, not a per-user login.
// We only ever store the SHA-256 hash of the bearer token, never the raw value,
// so a DB leak can't be replayed as a live admin session. Replaces the previous
// in-memory `Set` so sessions survive restarts and are shared across instances.
export const adminSessionsTable = pgTable("admin_sessions", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type AdminSession = typeof adminSessionsTable.$inferSelect;
