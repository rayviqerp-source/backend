import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { apiRouter } from "./routes/index.js";
import { errorHandler, notFound } from "./middleware/error.js";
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
        return callback(new Error(`Origin ${origin} is not allowed by CORS.`));
      },
    }),
  );
  app.use(express.json({ limit: "8mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "rayviq-backend", time: new Date().toISOString() });
  });

  app.use("/api", apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export { problem };
