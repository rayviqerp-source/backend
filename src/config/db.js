import mongoose from "mongoose";
import { env } from "./env.js";

/**
 * MongoDB connection.
 *
 * `MONGO_URI` in `.env` points at the Atlas cluster; local development can
 * override it with a local mongod (`mongodb://127.0.0.1:27017/rayviq`).
 */
export async function connectDb() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });
  const { host, name } = mongoose.connection;
  console.log(`[db] connected to ${host}/${name}`);
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
