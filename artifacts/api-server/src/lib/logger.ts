import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    // Belt-and-suspenders: even though handlers shouldn't log request bodies,
    // scrub credential-bearing fields if a body ever ends up on a log record.
    "req.body.otp",
    "req.body.code",
    "req.body.password",
    "req.body.token",
    "*.otp",
    "*.password",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
