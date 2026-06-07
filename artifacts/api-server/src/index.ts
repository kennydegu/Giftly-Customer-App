import app from "./app";
import { logger } from "./lib/logger";
import { startBirthdayDeliveryScheduler } from "./lib/birthday-delivery";
import { startNotificationOutboxScheduler } from "./lib/notification-outbox";

// Shared secrets that ship with a weak dev default. In production we refuse to
// boot if any is missing or still set to its default — otherwise a forgotten
// env var silently leaves admin/worker/merchant endpoints and QR signing wide
// open. Each pair is (env var name, dev default it must NOT equal).
const REQUIRED_PROD_SECRETS: ReadonlyArray<[string, string]> = [
  ["ADMIN_SECRET", "giftbite-admin-dev"],
  ["WORKER_SECRET", "giftly-worker-dev"],
  ["QR_SECRET", "giftbite-qr-secret-dev"],
];

function assertProductionSecrets(): void {
  if (process.env.NODE_ENV !== "production") return;
  const bad = REQUIRED_PROD_SECRETS.filter(
    ([name, devDefault]) => !process.env[name] || process.env[name] === devDefault,
  ).map(([name]) => name);
  if (bad.length > 0) {
    throw new Error(
      `Refusing to start in production: the following secrets are unset or using a ` +
        `known dev default: ${bad.join(", ")}. Set strong values in the environment.`,
    );
  }
}

assertProductionSecrets();

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Surface integration mode explicitly at boot so silent "everything is in
  // mock/dry-run" regressions are obvious in the logs instead of only showing
  // up as a missing charge or missing SMS later.
  const stripeLive = !!process.env.STRIPE_SECRET_KEY;
  const stripePub = !!process.env.STRIPE_PUBLISHABLE_KEY;
  if (stripeLive && stripePub) {
    logger.info("Stripe: LIVE (secret + publishable keys configured)");
  } else if (stripeLive && !stripePub) {
    logger.warn(
      "Stripe: PARTIAL (STRIPE_SECRET_KEY set, STRIPE_PUBLISHABLE_KEY missing) — " +
        "mobile wallet (Apple/Google Pay) and SetupIntent flows will fail on the client",
    );
  } else {
    logger.warn(
      "Stripe: MOCK (STRIPE_SECRET_KEY missing) — gifts will return pi_mock_* ids and no card will be charged",
    );
  }

  const twAcct = !!process.env.TWILIO_ACCOUNT_SID;
  const twTok = !!process.env.TWILIO_AUTH_TOKEN;
  const twFrom = !!process.env.TWILIO_PHONE_NUMBER;
  const twFlag = (process.env.TWILIO_ENABLED ?? "").toLowerCase();
  const twEnabled =
    twFlag === "true" || twFlag === "1" || twFlag === "yes"
      ? true
      : twFlag === "false" || twFlag === "0" || twFlag === "no"
        ? false
        : process.env.NODE_ENV === "production";
  if (twAcct && twTok && twFrom && twEnabled) {
    logger.info("Twilio: LIVE (SMS will be sent for real)");
  } else if (!twAcct || !twTok || !twFrom) {
    const missing = [
      !twAcct && "TWILIO_ACCOUNT_SID",
      !twTok && "TWILIO_AUTH_TOKEN",
      !twFrom && "TWILIO_PHONE_NUMBER",
    ]
      .filter(Boolean)
      .join(", ");
    logger.warn({ missing }, "Twilio: DRY-RUN (missing env vars) — SMS will be logged, not sent");
  } else {
    logger.warn(
      "Twilio: DRY-RUN (TWILIO_ENABLED is off) — set TWILIO_ENABLED=true to send real SMS",
    );
  }
  // In production, the daily birthday-scheduled gift delivery is fired by an
  // external Replit Scheduled Deployment that POSTs to
  // /api/workers/birthday-delivery — running it in-process as well would
  // double-fire under horizontal scaling and is unreliable across restarts.
  // We keep the in-process scheduler available for local dev only so
  // developers don't need to wire up cron to exercise the worker.
  if (process.env.NODE_ENV !== "production") {
    startBirthdayDeliveryScheduler();
    // Same dev-only rationale: sweep the SMS outbox in-process so retries work
    // locally without wiring up cron.
    startNotificationOutboxScheduler();
  } else {
    logger.info(
      "Skipping in-process schedulers in production; external scheduled " +
        "deployments must trigger POST /api/workers/birthday-delivery (daily) " +
        "and POST /api/workers/process-notifications (every few minutes).",
    );
  }
});
