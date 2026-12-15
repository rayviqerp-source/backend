import mongoose from "mongoose";
import { env } from "./env.js";
import { problem } from "../utils/problem.js";

/**
 * MongoDB connection.
 *
 * `MONGO_URI` in `.env` points at the Atlas cluster; local development can
 * override it with a local mongod (`mongodb://127.0.0.1:27017/rayviq`).
 *
 * The connection is opened lazily and cached. On Vercel every cold start gets a
 * fresh module instance, so the promise is reused across warm invocations and
 * a failed connection can be retried on the next request instead of killing
 * the function.
 */
/** Fail fast when the Atlas password is still a literal placeholder. */
function assertRealCredentials(uri) {
  const match = uri.match(/:\/\/([^@]+)@/);
  if (!match) return; // local mongod URIs carry no credentials
  const userinfo = match[1];
  const password = userinfo.slice(userinfo.indexOf(":") + 1);
  if (password.startsWith("<") && password.endsWith(">")) {
    throw new Error(
      "MONGO_URI still contains a placeholder password. Replace the <...> token in backend/.env with the Atlas database user's real password (URL-encode special characters).",
    );
  }
}

let connectionPromise = null;

export async function connectDb() {
  if (connectionPromise) return connectionPromise;

  assertRealCredentials(env.mongoUri);
  mongoose.set("strictQuery", true);

  /* Keep this below Vercel's default (10s) function timeout so a bad URI or
     a blocked Atlas IP whitelist returns a clean API error instead of the
     platform's FUNCTION_INVOCATION_FAILED. */
  connectionPromise = mongoose
    .connect(env.mongoUri, {
      serverSelectionTimeoutMS: Number(process.env.MONGO_SELECTION_TIMEOUT_MS ?? 8000),
      bufferCommands: false,
    })
    .then((m) => {
      const { host, name } = m.connection;
      console.log(`[db] connected to ${host}/${name}`);
      return m.connection;
    })
    .catch((error) => {
      connectionPromise = null; // allow a retry on the next invocation
      throw error;
    });

  return connectionPromise;
}

/** Express middleware: open (and reuse) the DB connection before route handlers. */
export async function ensureDb(req, _res, next) {
  if (!process.env.MONGO_URI) {
    return next(
      problem({
        status: 503,
        title: "Database not configured",
        detail:
          "MONGO_URI is not set on the server. Add it to the Vercel project's Environment Variables and redeploy.",
        type: "https://rayviq.example/problems/database-not-configured",
        code: "database_not_configured",
        instance: req.originalUrl,
      }),
    );
  }
  try {
    await connectDb();
    next();
  } catch (error) {
    console.error("[db] connection failed:", error.message);
    next(
      problem({
        status: 503,
        title: "Database unavailable",
        detail:
          "The API could not connect to MongoDB. Check MONGO_URI and the cluster's network access rules.",
        type: "https://rayviq.example/problems/database-unavailable",
        code: "database_unavailable",
        instance: req.originalUrl,
      }),
    );
  }
}

export async function disconnectDb() {
  await mongoose.disconnect();
  connectionPromise = null;
}
