// Internal worker endpoints. Currently exposes a manual trigger for the
// birthday-scheduled gift delivery job so ops/cron can fire it on demand.
//
// Auth: gated behind a shared secret in the `x-worker-secret` header. The
// secret defaults to a dev value but should always be set via env in prod.

import { Router, type Request, type Response, type NextFunction } from "express";
import { runBirthdayDelivery } from "../lib/birthday-delivery";
import { processNotificationOutbox } from "../lib/notification-outbox";

const router = Router();

const WORKER_SECRET = process.env.WORKER_SECRET || "giftly-worker-dev";

function requireWorker(req: Request, res: Response, next: NextFunction) {
  if (req.header("x-worker-secret") !== WORKER_SECRET) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

router.post("/workers/birthday-delivery", requireWorker, async (req, res) => {
  try {
    const result = await runBirthdayDelivery();
    res.json({ ok: true, ...result });
  } catch (err) {
    req.log.error({ err }, "Birthday delivery worker run failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

// Retry sweeper for the durable SMS outbox. Production fires this on a short
// cadence (every few minutes) via an external Replit Scheduled Deployment;
// in dev an in-process scheduler does the same (see index.ts).
router.post("/workers/process-notifications", requireWorker, async (req, res) => {
  try {
    const result = await processNotificationOutbox();
    res.json({ ok: true, ...result });
  } catch (err) {
    req.log.error({ err }, "Notification outbox worker run failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
