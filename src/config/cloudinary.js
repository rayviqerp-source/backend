import { v2 as cloudinary } from "cloudinary";
import { env, uploadsEnabled } from "./env.js";

if (uploadsEnabled) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

/**
 * Uploads a repair photo to Cloudinary and returns the stored asset.
 *
 * When the Cloudinary credentials are missing the upload endpoint reports
 * that uploads are unavailable instead of failing the whole request — the
 * repair request itself can still be raised without a photo.
 */
export async function uploadRepairPhoto({ buffer, filename, customerId }) {
  if (!uploadsEnabled) {
    const error = new Error("Photo uploads are not configured on this deployment.");
    error.status = 503;
    error.code = "uploads_unavailable";
    throw error;
  }

  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "rayviq/repair-requests",
        resource_type: "image",
        public_id: `repair-${customerId}-${Date.now()}`,
      },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buffer);
  });

  return {
    name: filename,
    kind: "image",
    sizeKb: Math.round((result.bytes ?? 0) / 1024),
    url: result.secure_url,
    uploadedAt: new Date().toISOString(),
  };
}

/**
 * Uploads a repair company logo into its own Cloudinary folder so it is not
 * mixed with request evidence photos. Returns the hosted URL stored on the
 * ServicePartner record and served publicly in the repair directory.
 */
export async function uploadCompanyLogo({ buffer, filename, partnerId }) {
  if (!uploadsEnabled) {
    const error = new Error("Logo uploads are not configured on this deployment.");
    error.status = 503;
    error.code = "uploads_unavailable";
    throw error;
  }

  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "rayviq/company-logos",
        resource_type: "image",
        public_id: `logo-${partnerId}-${Date.now()}`,
      },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buffer);
  });

  return {
    name: filename,
    url: result.secure_url,
    sizeKb: Math.round((result.bytes ?? 0) / 1024),
    uploadedAt: new Date().toISOString(),
  };
}
