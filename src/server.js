import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./config/db.js";
import { env } from "./config/env.js";

/** Boots the API: connect to MongoDB, then start listening. */
async function start() {
  try {
    await connectDb();
  } catch (error) {
    console.error(
      `[db] connection failed (${error.name}${error.code ? ` / ${error.code}` : ""}): ${error.message}`,
    );
    process.exit(1);
  }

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
