import express, { type Express } from "express";
import cors, { type CorsOptions } from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import router from "./routes";
import webhooksRouter from "./routes/webhooks";
import { logger } from "./lib/logger";

const app: Express = express();

// Trust the Replit/load-balancer proxy so express-rate-limit and req.ip see the
// real client address from X-Forwarded-For instead of the proxy's.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Baseline security headers. Cross-origin resource policy is relaxed because
// the API serves media (e.g. thank-you photos/videos) consumed by the native
// app and other origins.
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

// CORS allowlist. Native iOS/Android apps send no Origin header, so those
// requests are always allowed; browser origins must be present in
// ALLOWED_ORIGINS (comma-separated). In non-production with nothing configured
// we fall back to permissive CORS so local web/dev tooling keeps working.
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // No Origin header → native app, curl, server-to-server. Allow.
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    // Permit any origin only outside production when no allowlist is set,
    // so developers aren't blocked locally. Production must configure the list.
    if (allowedOrigins.length === 0 && process.env.NODE_ENV !== "production") {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
};
app.use(cors(corsOptions));

// Stripe webhooks must be mounted BEFORE express.json() and the rate limiter:
// signature verification needs the raw request bytes (its own express.raw
// parser runs inside the router), and Stripe can deliver bursts/retries that a
// limiter would wrongly drop.
app.use("/api", webhooksRouter);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Loose global limiter as a blanket abuse guard. Strict per-route limiters for
// credential/abuse-sensitive endpoints are applied inside their routers.
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", globalLimiter);

app.use("/api", router);

export default app;
