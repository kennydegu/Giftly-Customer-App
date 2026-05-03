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
  // Start the daily birthday-scheduled gift delivery worker once the HTTP
  // server is up. The scheduler is idempotent and self-unrefs.
  startBirthdayDeliveryScheduler();
});
