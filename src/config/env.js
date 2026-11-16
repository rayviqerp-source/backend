import "dotenv/config";

/**
 * Environment configuration.
 *
 * Values come from the repository `.env` (git-ignored). Anything the service
 * cannot run without is validated at boot so a misconfigured deployment fails
 * fast instead of at the first request.
 */

function required(key, fallback) {
  const value = process.env[key] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 4000),
  mongoUri: required("MONGO_URI", "mongodb://127.0.0.1:27017/rayviq"),
  jwtSecret: required("JWT_SECRET", "rayviq-development-secret"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "2h",
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? "7d",
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? "",
    apiKey: process.env.CLOUDINARY_API_KEY ?? "",
    apiSecret: process.env.CLOUDINARY_API_SECRET ?? "",
  },
  corsOrigin: process.env.CORS_ORIGIN ?? "*",
};

/** True when the Cloudinary credentials needed for photo uploads are set. */
export const uploadsEnabled = Boolean(
  env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret,
);
