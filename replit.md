# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express 5 API server (port 8080)
│   ├── giftbite/           # Expo mobile app (iOS + Android + Web)
│   └── mockup-sandbox/     # Vite component preview server
├── lib/
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Giftly App

Full-stack food gifting app. Users browse real restaurant menus, select dishes, and send as digital gifts via SMS. Recipients redeem via QR code at the restaurant.

### Color Palette
- Primary: #E8442A (coral red)
- Accent: #F5A623 (golden amber)
- Background: #FFF9F7

### App Screens
- **Onboarding** (3 slides) → Login → OTP Verify
- **Home tab**: Featured restaurants, occasions, all restaurants
- **Browse tab**: Search + cuisine filter
- **Gifts tab**: Sent/received gifts, QR reveal
- **Profile tab**: User info, logout, merchant link
- **Restaurant detail**: Menu items with categories, cart CTA
- **Item detail**: Quantity selector, add to gift
- **Gift builder**: Recipient, occasion, message, price breakdown
- **Checkout**: Card payment form (Stripe or mock in dev)
- **Gift confirmation**: Success animation + next steps
- **Gift reveal**: Message + QR code reveal
- **Merchant dashboard**: Stats + QR validation

### API Endpoints (all under /api)
- POST /auth/send-otp, POST /auth/verify-otp
- GET /restaurants, GET /restaurants/featured, GET /restaurants/:id
- POST /gifts, GET /gifts, GET /gifts/:id, GET /gifts/:id/qr
- POST /gifts/redeem
- POST /payments/gift/:giftId
- GET /merchant/dashboard, GET /merchant/gifts, POST /merchant/validate-qr

### Business Logic
- 10% convenience fee (GIFT_FEE_PERCENT env var)
- Stripe real payments when STRIPE_SECRET_KEY set, mock otherwise
- Twilio SMS when TWILIO_* set, dev logs OTP in response
- QR codes: HMAC-signed, single-use
- Gift expiry: 90 days

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references. This means:

- **Always typecheck from the root** — run `pnpm run typecheck` (which runs `tsc --build --emitDeclarationOnly`). This builds the full dependency graph so that cross-package imports resolve correctly. Running `tsc` inside a single package will fail if its dependencies haven't been built yet.
- **`emitDeclarationOnly`** — we only emit `.d.ts` files during typecheck; actual JS bundling is handled by esbuild/tsx/vite...etc, not `tsc`.
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in its `references` array. `tsc --build` uses this to determine build order and skip up-to-date packages.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages that define it
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server. Routes live in `src/routes/` and use `@workspace/api-zod` for request and response validation and `@workspace/db` for persistence.

- Entry: `src/index.ts` — reads `PORT`, starts Express
- App setup: `src/app.ts` — mounts CORS, JSON/urlencoded parsing, routes at `/api`
- Routes: `src/routes/index.ts` mounts sub-routers; `src/routes/health.ts` exposes `GET /health` (full path: `/api/health`)
- Depends on: `@workspace/db`, `@workspace/api-zod`
- `pnpm --filter @workspace/api-server run dev` — run the dev server
- `pnpm --filter @workspace/api-server run build` — production esbuild bundle (`dist/index.cjs`)
- Build bundles an allowlist of deps (express, cors, pg, drizzle-orm, zod, etc.) and externalizes the rest

### `lib/db` (`@workspace/db`)

Database layer using Drizzle ORM with PostgreSQL. Exports a Drizzle client instance and schema models.

- `src/index.ts` — creates a `Pool` + Drizzle instance, exports schema
- `src/schema/index.ts` — barrel re-export of all models
- `src/schema/<modelname>.ts` — table definitions with `drizzle-zod` insert schemas (no models definitions exist right now)
- `drizzle.config.ts` — Drizzle Kit config (requires `DATABASE_URL`, automatically provided by Replit)
- Exports: `.` (pool, db, schema), `./schema` (schema only)

Production migrations are handled by Replit when publishing. In development, we just use `pnpm --filter @workspace/db run push`, and we fallback to `pnpm --filter @workspace/db run push-force`.

#### Deployment runbook — schema changes

The schema source of truth is `lib/db/src/schema/*.ts`. SQL diffs for audit/history are kept in `lib/db/drizzle/` (generated via `drizzle-kit generate`).

When publishing a release that includes schema changes:

1. Confirm the change is present in `lib/db/src/schema/*.ts` and applied to dev (`pnpm --filter @workspace/db run push`).
2. Click Publish. Replit's publish flow diffs the dev schema against production and applies the SQL to the production database (renames must be confirmed in the Publish UI).
3. If the change requires data backfill (e.g. populating new columns on existing rows), run the appropriate one-off script against the production `DATABASE_URL` after publish completes — for example, `node lib/db/backfill-coords.mjs` for the restaurants `latitude`/`longitude` columns added by the Find-Nearby feature. The columns are nullable, so existing rows are tolerated as NULL until the backfill runs.
4. Post-deploy verification: confirm the change landed by querying production. For the coordinate columns, check that the columns exist and inspect the populated/null counts, e.g. `SELECT COUNT(*) FILTER (WHERE latitude IS NOT NULL) AS with_coords, COUNT(*) FILTER (WHERE latitude IS NULL) AS without_coords FROM restaurants;`. The query should run without a "column does not exist" error, and `without_coords` should be 0 after the backfill.

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec (`openapi.yaml`) and the Orval config (`orval.config.ts`). Running codegen produces output into two sibling packages:

1. `lib/api-client-react/src/generated/` — React Query hooks + fetch client
2. `lib/api-zod/src/generated/` — Zod schemas

Run codegen: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)

Generated Zod schemas from the OpenAPI spec (e.g. `HealthCheckResponse`). Used by `api-server` for response validation.

### `lib/api-client-react` (`@workspace/api-client-react`)

Generated React Query hooks and fetch client from the OpenAPI spec (e.g. `useHealthCheck`, `healthCheck`).

### `scripts` (`@workspace/scripts`)

Utility scripts package. Each script is a `.ts` file in `src/` with a corresponding npm script in `package.json`. Run scripts via `pnpm --filter @workspace/scripts run <script>`. Scripts can import any workspace package (e.g., `@workspace/db`) by adding it as a dependency in `scripts/package.json`.

Notable scripts:
- `trigger-birthday-delivery` — POSTs to the API server's `/api/workers/birthday-delivery` endpoint. Used by the Replit Scheduled Deployment that runs the daily birthday-gift delivery (see deployment notes below). Requires `WORKER_SECRET` and `WORKER_TARGET_URL` env vars.

## Deployment notes — Birthday delivery scheduled job

The birthday-scheduled gift delivery (gifts created with a future `scheduledFor`, charged immediately, held in `status='scheduled'`) is fired by an **external Replit Scheduled Deployment**, not by an in-process timer. The in-process `setInterval` scheduler in `artifacts/api-server/src/lib/birthday-delivery.ts` is gated to `NODE_ENV !== "production"` so it only runs locally; production relies entirely on the external trigger to avoid double-fires under horizontal scaling and missed runs across restarts.

To (re)configure the scheduled job:

1. Create a **Scheduled Deployment** in the Publishing UI for this project.
2. Set the run command to `pnpm --filter @workspace/scripts run trigger-birthday-delivery`.
3. Set the cron schedule to once per day in the deployment region's morning (e.g. `0 9 * * *` for 9am region-local).
4. In the scheduled deployment's environment, set:
   - `WORKER_SECRET` — must match the API server deployment's `WORKER_SECRET`.
   - `WORKER_TARGET_URL` — full URL of the API endpoint, e.g. `https://<your-api-deployment>.replit.app/api/workers/birthday-delivery`.
5. The script exits non-zero on network failure or non-2xx response, so failures surface in the scheduled deployment's run history.

The endpoint itself (`POST /api/workers/birthday-delivery`, defined in `artifacts/api-server/src/routes/workers.ts`) remains available for manual ops triggers as well — same `x-worker-secret` header.
