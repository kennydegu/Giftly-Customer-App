import rateLimit from "express-rate-limit";

// Strict limiter for credential / abuse-sensitive endpoints: OTP send+verify
// (SMS cost + code brute-force), admin login, and merchant QR redemption.
// Keyed by client IP. 5 attempts per 15 minutes is generous for humans and
// hostile to scripted brute-forcing.
export const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Please try again later." },
});
