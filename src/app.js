import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { apiRouter } from "./routes/index.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { ensureDb } from "./config/db.js";
import { problem } from "./utils/problem.js";

/**
 * RAYVIQ API application.
 *
 * Error responses use RFC 7807 problem documents, as documented in the
 * repository README.
 */
export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: (origin, callback) => {
        // Requests without an Origin header (curl, server-to-server, etc.)
        // are not subject to browser CORS checks.
        if (!origin) return callback(null, true);
        if (env.corsOrigins.includes("*")) return callback(null, true);
        const requested = origin.replace(/\/+$/, "");
        if (env.corsOrigins.includes(requested)) return callback(null, true);
        // Not allowed: omit CORS headers so the browser blocks the response.
        return callback(null, false);
      },
    }),
  );
  /* Reject browser requests from unknown origins immediately — before the DB
     middleware — so a hostile preflight cannot turn into a server error. */
  app.use((req, _res, next) => {
    const origin = req.headers.origin;
    if (!origin || env.corsOrigins.includes("*")) return next();
    if (env.corsOrigins.includes(origin.replace(/\/+$/, ""))) return next();
    return next(
      problem({
        status: 403,
        title: "Origin not allowed",
        detail: `Origin ${origin} is not allowed by CORS.`,
        type: "https://rayviq.example/problems/origin-not-allowed",
        code: "origin_not_allowed",
        instance: req.originalUrl,
      }),
    );
  });
  app.use(express.json({ limit: "8mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "rayviq-backend", time: new Date().toISOString() });
  });

  /* Health stays DB-free; every other API route waits for the shared, cached
     connection so a slow database never kills a serverless invocation. */
  app.use("/api", ensureDb, apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export { problem };
