import app from "./app";
import { logger } from "./lib/logger";
import { startBirthdayDeliveryScheduler } from "./lib/birthday-delivery";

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
  // In production, the daily birthday-scheduled gift delivery is fired by an
  // external Replit Scheduled Deployment that POSTs to
  // /api/workers/birthday-delivery — running it in-process as well would
  // double-fire under horizontal scaling and is unreliable across restarts.
  // We keep the in-process scheduler available for local dev only so
  // developers don't need to wire up cron to exercise the worker.
  if (process.env.NODE_ENV !== "production") {
    startBirthdayDeliveryScheduler();
  } else {
    logger.info(
      "Skipping in-process birthday delivery scheduler in production; " +
        "external scheduled deployment is responsible for triggering " +
        "POST /api/workers/birthday-delivery once per day.",
    );
  }
});
