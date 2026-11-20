import mongoose from "mongoose";
import { env } from "./env.js";

/**
 * MongoDB connection.
 *
 * `MONGO_URI` in `.env` points at the Atlas cluster; local development can
 * override it with a local mongod (`mongodb://127.0.0.1:27017/rayviq`).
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

export async function connectDb() {
  assertRealCredentials(env.mongoUri);
  mongoose.set("strictQuery", true);
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 30000,
  });
  const { host, name } = mongoose.connection;
  console.log(`[db] connected to ${host}/${name}`);
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
