// Internal worker endpoints. Currently exposes a manual trigger for the
// birthday-scheduled gift delivery job so ops/cron can fire it on demand.
//
// Auth: gated behind a shared secret in the `x-worker-secret` header. The
// secret defaults to a dev value but should always be set via env in prod.

import { Router } from "express";
import { runBirthdayDelivery } from "../lib/birthday-delivery";

const router = Router();

const WORKER_SECRET = process.env.WORKER_SECRET || "giftly-worker-dev";

router.post("/workers/birthday-delivery", async (req, res) => {
  const provided = req.header("x-worker-secret");
  if (provided !== WORKER_SECRET) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const result = await runBirthdayDelivery();
    res.json({ ok: true, ...result });
  } catch (err) {
    req.log.error({ err }, "Birthday delivery worker run failed");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
