# Giftly Backend — Deployment Readiness & Security Recommendations

_Last updated: 2026-05-31. Target environment: **Replit Deployments** (managed
Postgres, object-storage sidecar, scheduled-deployment cron)._

This document is the prioritized backlog to take the Giftly API server to
production. The **Critical** and **High** tiers have been implemented (see
"Status: ✅ Fixed"); the **Medium** tier is scoped but not yet done.

A quick note on what's already solid, so it isn't re-litigated:

- ✅ All DB access uses Drizzle's parameterized query builder — **no SQL injection** surface.
- ✅ `STRIPE_SECRET_KEY` is server-only; only the publishable key reaches the client.
- ✅ Charge amounts are computed **server-side** from menu/tab data and re-verified against the PaymentIntent before a gift is marked paid (`payments.ts`).
- ✅ **No raw card data (PAN/CVV)** ever touches the server — cards are tokenized by Stripe; we store only `pm_*` ids + last4.
- ✅ SetupIntent ownership is verified before a saved card is attached.

---

## CRITICAL — fixed in this pass

| ID | Issue | File(s) | Status |
|----|-------|---------|--------|
| C1 | CORS open to every origin (`cors()`); no security headers | `src/app.ts` | ✅ Fixed |
| C2 | Session/OTP/admin tokens generated with `Math.random()` (predictable) | `src/lib/auth.ts`, `src/routes/auth.ts`, `src/routes/admin.ts` | ✅ Fixed |
| C3 | OTP codes & session tokens stored in **plaintext** in the DB | `src/lib/auth.ts`, `src/routes/auth.ts` | ✅ Fixed |
| C4 | Merchant dashboard/gifts/redeem **unauthenticated**; redemption had a check-then-update race (double-redeem) | `src/routes/merchant.ts` | ✅ Fixed |
| C5 | No rate limiting anywhere (OTP/SMS spam, admin password brute-force) | `src/app.ts`, `src/lib/rate-limit.ts`, auth/admin/merchant routes | ✅ Fixed |
| C6 | Card charges sent to Stripe **without idempotency keys** → double-charge on retry | `src/routes/payments.ts` | ✅ Fixed |
| C7 | Weak dev-default secrets (`ADMIN_SECRET`, `WORKER_SECRET`, `QR_SECRET`) shipped silently if env unset | `src/index.ts` | ✅ Fixed |
| C8 | No phone validation on `send-otp`; OTP written to logs | `src/routes/auth.ts`, `src/lib/logger.ts` | ✅ Fixed |

### What changed

- **C1 — CORS + headers.** `cors()` replaced with an allowlist driven by
  `ALLOWED_ORIGINS` (comma-separated). Requests with **no `Origin`** (native
  iOS/Android, server-to-server) are always allowed; browser origins must be on
  the list. In non-production with no list configured, CORS stays permissive so
  local dev isn't blocked. Added `helmet` for baseline headers (HSTS, nosniff,
  frame options). `trust proxy` is set so rate limiting sees the real client IP
  behind Replit's proxy.
- **C2 — CSPRNG tokens.** `generateToken()` now uses
  `crypto.randomBytes(32)` (256-bit); ids use `crypto.randomUUID()`; the admin
  token uses `randomBytes` too.
- **C3 — Hash at rest.** Only `sha256(token)` / `sha256(otp)` are stored; the
  raw value is returned/sent once and hashed on lookup. **No schema migration**
  (reuses the existing `token`/`code` columns). _Operational note: deploying
  this invalidates existing sessions (users re-login) and any in-flight OTPs._
- **C4 — Merchant auth + atomic redeem.** All three `/merchant/*` routes now
  require a logged-in user (`requireAuth`) and are **scoped to the restaurant(s)
  that user manages** — a restaurant is managed by the user whose phone/email
  matches its `merchantPhone`/`merchantEmail`. This powers the in-app merchant
  screen (`giftbite/app/merchant.tsx`, which sends the user's token) while
  ensuring one merchant can't see another's gifts/revenue; non-merchants get
  403. (An earlier iteration used a shared `MERCHANT_SECRET`; replaced by this
  real per-user scoping, so no merchant secret is needed.) Redemption is a
  single conditional `UPDATE ... WHERE id = ? AND status <> 'redeemed'` with
  `RETURNING`, so concurrent scans can't redeem twice; the redeeming restaurant
  is recorded in `redeemedBy`.
- **C5 — Rate limiting.** Loose global limiter (300/15min) on `/api`; strict
  limiter (5/15min) on `send-otp`, `verify-otp`, `admin/auth`, and
  `merchant/validate-qr`. `send-otp` also invalidates prior unused OTPs so only
  the latest code is valid.
- **C6 — Idempotency.** Both charge paths pass a stable
  `idempotencyKey` (`charge-gift-<id>` / `pi-gift-<id>`); Stripe replays the
  original charge on retry instead of double-charging.
- **C7 — Secret guard.** In `NODE_ENV=production` the server refuses to boot if
  `ADMIN_SECRET`, `WORKER_SECRET`, or `QR_SECRET` is unset or
  still equal to its dev default.
- **C8 — Validation + log hygiene.** `send-otp` validates E.164 (reusing
  `isE164`); the OTP is no longer logged; logger `redact` list extended with
  `otp`/`code`/`password`/`token` fields.

---

## HIGH — recommended before or shortly after launch

1. **Stripe webhooks + reconciliation.** ✅ **Fixed.** Added
   `POST /api/webhooks/stripe` (`src/routes/webhooks.ts`) with dependency-free
   HMAC **signature verification** + timestamp/replay tolerance
   (`src/lib/stripe-webhook.ts`), gated on `STRIPE_WEBHOOK_SECRET`. It is mounted
   before `express.json()` and the rate limiter so the raw body is preserved.
   Handlers reconcile idempotently:
   - `payment_intent.succeeded` → atomically flips a gift stuck in `pending` to
     `paid` and fires the recipient SMS/push via the shared `announceGiftPaid`
     (`src/lib/gift-notifications.ts`, extracted from `payments.ts` so the sync
     and async paths stay identical). Scheduled gifts and group-gift
     contributions are deliberately left to their own flows.
   - `charge.refunded` → marks the matching gift `refunded`.
   - `payment_intent.payment_failed` → logged; gift stays `pending`.

   Processing errors return 500 so Stripe retries. **Action remaining:** set
   `STRIPE_WEBHOOK_SECRET` in Replit Secrets and register the endpoint URL +
   the three event types in the Stripe Dashboard.
2. **Payment↔SMS consistency.** ✅ **Fixed.** Added a durable **notification
   outbox** (`notification_outbox` table; `src/lib/notification-outbox.ts`).
   `announceGiftPaid` (now in `src/lib/gift-notifications.ts`) **awaits** an
   outbox insert before reporting success, then sends immediately on a
   best-effort basis. A retry worker re-sends anything left `pending` with
   exponential backoff (~1m→32m, 6 attempts), distinguishing terminal outcomes
   (preference opt-out, invalid phone, Twilio 4xx) from retryable ones (network,
   Twilio 429/5xx). Worker is exposed at `POST /api/workers/process-notifications`
   (gated by `WORKER_SECRET`) and runs in-process in dev. Row statuses
   (`sent`/`skipped`/`failed` + `last_error`/`attempts`) give ops visibility.
   **Actions remaining:** (a) run the schema change on deploy
   (`pnpm --filter @workspace/db run push`, or Replit publish diff —
   `lib/db/drizzle/0012_add_notification_outbox.sql` documents the DDL); (b) add a
   Replit Scheduled Deployment hitting `process-notifications` every few minutes.
3. **Encrypt `restaurants.posApiKey`.** ✅ **Fixed.** Added AES-256-GCM
   envelope encryption (`src/lib/secret-encryption.ts`) keyed by
   `POS_ENCRYPTION_KEY`. The key is encrypted on write (admin create/update) and
   decrypted only where used — the POS bearer call and the inbound POS-webhook
   shared-secret check (`routes/restaurants.ts`), plus the authenticated admin
   edit form. Stored values carry an `enc:v1:` prefix, so legacy plaintext rows
   keep working and get encrypted the next time they're saved (no migration).
   GCM authentication means a tampered ciphertext fails closed.
   **Action remaining:** set `POS_ENCRYPTION_KEY` (32 bytes; 64 hex chars) in
   Replit Secrets if POS integration is used — without it the key is stored
   unencrypted and the server logs a one-time warning.
4. **Real per-merchant accounts.** ⏳ **Partially done.** C4 now authenticates
   `/merchant/*` as a logged-in user and scopes results to restaurants matched by
   `merchantPhone`/`merchantEmail` — enough for the in-app merchant screen and to
   stop cross-restaurant data leakage. Still worth a first-class model: a proper
   merchant/restaurant membership table (multiple staff per restaurant, roles,
   invites) instead of relying on a phone/email field match.
5. **Session lifetime / rotation.** ✅ **Fixed.** Replaced the 90-day *absolute*
   token expiry with a **30-day sliding (inactivity) window** (`src/lib/auth.ts`):
   `requireAuth` extends the expiry on use (at most ~once/day per token), so
   active users are never logged out while abandoned sessions die after 30 days.
   Added `POST /auth/logout` (server-side revocation — deletes the token row) and
   wired the app's `logout()` to call it best-effort. (Tokens are already stored
   as hashes from C3.)
6. **Admin sessions are in-memory.** ✅ **Fixed.** Replaced the in-memory `Set`
   in `routes/admin.ts` with a DB-backed `admin_sessions` table
   (`lib/db/src/schema/admin-sessions.ts`) that stores **only the token hash**
   (`sha256`, reusing `hashToken` from `lib/auth.ts`) — never the raw bearer
   token. Sessions now survive restarts and work across instances. They carry a
   **7-day sliding (inactivity) TTL** (shorter than the 30-day user window since
   admin is a single shared high-privilege secret); `requireAdmin` is async,
   rejects missing/expired tokens, and extends the expiry on use (~once/day per
   token). `admin/auth` opportunistically deletes expired rows and uses a
   constant-time (`timingSafeEqual`) password compare; `admin/logout` deletes the
   session row. The `POST /admin/auth → {token}` / Bearer contract is unchanged,
   so the admin web app and the phone app are untouched. **Action remaining:**
   run the schema change on deploy (`pnpm --filter db push`; also run by
   `scripts/post-merge.sh`). _Operational note: deploying invalidates existing
   in-memory admin sessions (one-time admin re-login)._
7. **Missing FK.** ✅ **Fixed.** Added the FK
   `tab_checks.coveredByGiftId → gifts.id` (`ON DELETE SET NULL`) in the schema
   plus migration `0013_add_tab_checks_gift_fk.sql` (which defensively NULLs any
   orphans first — a no-op today since the column is never written). Applied on
   deploy via `pnpm --filter db push`.

---

## MEDIUM — hardening / hygiene

1. **Consistent request validation.** Generated zod schemas exist in
   `lib/api-zod` but aren't enforced in most handlers. Validate request bodies
   on all write routes (gifts, group-gifts, users, payment-methods).
2. **IDOR sweep on `GET /:id` routes.** `payments.ts` correctly checks
   `senderId`; audit the remaining by-id reads (e.g. `gifts.ts` GET-by-id) to
   confirm the caller is sender/recipient before returning a gift.
3. **Trim client-facing error detail.** A few payment paths echo
   `err.message` straight to the client (`payments.ts`). Return user-safe
   messages; keep the detail in logs.
4. **OTP attempt ceiling.** Rate limiting now covers brute force at the IP
   level; consider a per-phone attempt counter as defense-in-depth.

---

## Required production environment variables (Replit Secrets)

**Must be set to strong values (boot now fails without them):**
`ADMIN_SECRET`, `WORKER_SECRET`, `QR_SECRET`

**Core:** `DATABASE_URL` (Replit-provided), `PORT`, `NODE_ENV=production`

**CORS:** `ALLOWED_ORIGINS` — comma-separated browser origins (e.g. the admin
web app domain). Native apps need no entry.

**Payments (for real charges):** `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`,
and `STRIPE_WEBHOOK_SECRET` (now required for the live webhook receiver — copy it
from the Stripe Dashboard endpoint config). Client:
`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_STRIPE_MERCHANT_COUNTRY`.

**SMS (for real texts):** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_PHONE_NUMBER`, `TWILIO_ENABLED=true`.

**POS integration (if used):** `POS_ENCRYPTION_KEY` — 32 bytes (64 hex chars)
used to encrypt each restaurant's POS API key at rest. Required to actually
protect those secrets; absent it, they're stored plaintext (with a boot/runtime
warning).

**Optional:** `GIFT_FEE_PERCENT` (default 10), `GIFTLY_DOWNLOAD_URL`,
`LOG_LEVEL`.

The server logs Stripe/Twilio mode (`LIVE` / `MOCK` / `DRY-RUN`) at boot — check
those lines after deploy to confirm real integrations are active.

---

## How the Critical fixes were verified

- `pnpm --filter @workspace/api-server run build` — bundles clean.
- Boot with `NODE_ENV=production` + weak secrets → **refuses to start** (C7);
  with strong secrets → boots and logs integration modes.
- `curl` checks: disallowed Origin gets **no** `Access-Control-Allow-Origin`,
  allowed origin does (C1); helmet headers present; `/merchant/*` returns **401**
  without a user token and **403** for a logged-in non-merchant (C4); 6th rapid `send-otp` returns **429**
  (C5); invalid phone returns **400** with the E.164 message (C8).
- C2/C3/C6 verified by build + code review (full exercise needs a live DB +
  Stripe test keys).
