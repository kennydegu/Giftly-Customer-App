import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable, otpCodesTable, authTokensTable } from "@workspace/db/schema";
import { eq, and, gt } from "drizzle-orm";
import { randomInt } from "node:crypto";
import { generateId, generateToken, hashToken, sessionExpiry, requireAuth } from "../lib/auth";
import { isE164 } from "../lib/sms";
import { strictLimiter } from "../lib/rate-limit";

const router = Router();

function generateOtp(): string {
  // CSPRNG-backed 6-digit code (randomInt is uniform and unbiased).
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

router.post("/auth/send-otp", strictLimiter, async (req, res) => {
  const { phone } = req.body;
  if (!phone || typeof phone !== "string" || !isE164(phone)) {
    res.status(400).json({
      success: false,
      message: "A valid phone number in E.164 format (e.g. +14155550123) is required",
    });
    return;
  }

  const otp = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const id = generateId();

  // Invalidate any prior unused codes for this phone so only the most recent
  // code is ever valid — narrows the brute-force window alongside rate limiting.
  await db
    .update(otpCodesTable)
    .set({ used: 1 })
    .where(and(eq(otpCodesTable.phone, phone), eq(otpCodesTable.used, 0)));

  // Store only the hash of the OTP; the plaintext code lives just in the SMS.
  await db.insert(otpCodesTable).values({
    id,
    phone,
    code: hashToken(otp),
    expiresAt,
    used: 0,
  });

  // In production, send via Twilio. For now, log it and return success.
  // If TWILIO_ACCOUNT_SID is set, send real SMS
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
    try {
      const accountSid = process.env.TWILIO_ACCOUNT_SID;
      const authToken = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      const credentials = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
      const body = `Your Giftly verification code is: ${otp}`;
      const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
        method: "POST",
        headers: {
          "Authorization": `Basic ${credentials}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ From: from, To: phone, Body: body }).toString(),
      });
      req.log.info({ phone, status: response.status }, "SMS sent via Twilio");
    } catch (err) {
      req.log.error({ err }, "Twilio send error");
    }
  } else {
    // Never log the OTP itself. In development only, the code is returned in the
    // response body below so local testing works without a real SMS.
    req.log.info({ phone }, "OTP generated (Twilio not configured, dev mode)");
  }

  res.json({ success: true, message: "OTP sent", ...(process.env.NODE_ENV === "development" ? { otp } : {}) });
});

router.post("/auth/verify-otp", strictLimiter, async (req, res) => {
  const { phone, otp, name } = req.body;
  if (!phone || !otp) {
    res.status(400).json({ error: "Phone and OTP required" });
    return;
  }

  const now = new Date();
  const [otpRecord] = await db
    .select()
    .from(otpCodesTable)
    .where(
      and(
        eq(otpCodesTable.phone, phone),
        eq(otpCodesTable.code, hashToken(otp)),
        gt(otpCodesTable.expiresAt, now),
        eq(otpCodesTable.used, 0)
      )
    )
    .limit(1);

  if (!otpRecord) {
    res.status(400).json({ error: "Invalid or expired OTP" });
    return;
  }

  // Mark OTP as used
  await db
    .update(otpCodesTable)
    .set({ used: 1 })
    .where(eq(otpCodesTable.id, otpRecord.id));

  // Find or create user
  let [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.phone, phone))
    .limit(1);

  if (!user) {
    const userId = generateId();
    await db.insert(usersTable).values({
      id: userId,
      phone,
      name: name || null,
      isVerified: true,
    });
    [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  } else if (!user.isVerified) {
    await db.update(usersTable).set({ isVerified: true, name: name || user.name }).where(eq(usersTable.id, user.id));
    [user] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
  }

  // Create auth token. The raw token is returned to the client once; only its
  // hash is persisted so a DB leak can't be replayed as a live session. Expiry
  // uses the sliding 30-day window (extended on each authenticated request).
  const token = generateToken();
  await db.insert(authTokensTable).values({
    id: generateId(),
    userId: user.id,
    token: hashToken(token),
    expiresAt: sessionExpiry(),
  });

  const userOut = {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    profilePhoto: user.profilePhoto,
    giftBalance: Number(user.giftBalance) || 0,
    createdAt: user.createdAt,
  };

  res.json({ token, user: userOut });
});

// Revoke the caller's session server-side by deleting its token row. The client
// also clears its local copy; calling this ensures a stolen/retained token
// can't be reused after logout. requireAuth guarantees the bearer token is
// present and valid before we delete it.
router.post("/auth/logout", requireAuth, async (req, res) => {
  const raw = req.headers.authorization!.slice(7);
  try {
    await db.delete(authTokensTable).where(eq(authTokensTable.token, hashToken(raw)));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Logout failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
