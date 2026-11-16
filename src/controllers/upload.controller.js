import { uploadRepairPhoto } from "../config/cloudinary.js";
import { unprocessableProblem } from "../utils/problem.js";

/**
 * POST /api/uploads/photo
 *
 * Stores a repair photo and returns the asset descriptor that is attached
 * to a repair request. The body carries a data URL so the API needs no
 * multipart dependency:
 *
 *   { "name": "inverter.jpg", "dataUrl": "data:image/jpeg;base64,<...>" }
 */
export async function uploadPhoto(req, res) {
  const name = String(req.body?.name ?? "").trim();
  const dataUrl = String(req.body?.dataUrl ?? "").trim();

  if (!name) {
    throw unprocessableProblem("A file name is required.", req.originalUrl, "missing_name");
  }
  if (!dataUrl.startsWith("data:")) {
    throw unprocessableProblem(
      "Send the image as a data URL (data:image/png;base64,…).",
      req.originalUrl,
      "invalid_data_url",
    );
  }

  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) {
    throw unprocessableProblem("The uploaded image is empty.", req.originalUrl, "empty_file");
  }

  const attachment = await uploadRepairPhoto({
    buffer,
    filename: name,
    customerId: req.auth.customerId ?? req.auth.subject,
  });

  return res.status(201).json({ attachment });
}
