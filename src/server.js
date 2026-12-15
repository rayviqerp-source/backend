import { createApp } from "./app.js";
import { disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";

/**
 * Boots the API for local / long-running deployments.
 *
 * The MongoDB connection is opened lazily on the first request (see
 * `src/config/db.js`). Serverless deployments use `api/index.js` instead.
 */
function start() {
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[api] RAYVIQ backend listening on http://localhost:${env.port}/api`);
  });

  const shutdown = async (signal) => {
    console.log(`\n[api] ${signal} received — shutting down`);
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start();
