// Triggers the birthday-delivery worker by POSTing to the API server's
// `/api/workers/birthday-delivery` endpoint. Designed to be invoked by a
// Replit Scheduled Deployment (or any external cron) once per day.
//
// Required env:
//   - WORKER_SECRET: shared secret matching the API server's WORKER_SECRET
//   - WORKER_TARGET_URL: full URL of the API server, e.g.
//       https://giftly.replit.app/api/workers/birthday-delivery
//     (falls back to http://localhost:8080/api/workers/birthday-delivery for
//      local testing)
//
// Exit codes:
//   0 — endpoint returned 2xx
//   1 — network error or non-2xx response (causes the scheduled deployment
//        run to be marked as failed so it shows up in deployment logs)

const url =
  process.env.WORKER_TARGET_URL ||
  "http://localhost:8080/api/workers/birthday-delivery";
const secret = process.env.WORKER_SECRET;

if (!secret) {
  console.error("WORKER_SECRET env var is required");
  process.exit(1);
}

async function main() {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "x-worker-secret": secret as string,
        "content-type": "application/json",
      },
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "birthday-delivery trigger network error",
        url,
        err: err instanceof Error ? err.message : String(err),
      }),
    );
    process.exit(1);
  }

  const elapsedMs = Date.now() - startedAt;
  const text = await res.text();

  if (!res.ok) {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "birthday-delivery trigger failed",
        url,
        status: res.status,
        elapsedMs,
        body: text.slice(0, 500),
      }),
    );
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      level: "info",
      msg: "birthday-delivery trigger ok",
      url,
      status: res.status,
      elapsedMs,
      body: text.slice(0, 500),
    }),
  );
}

main();
