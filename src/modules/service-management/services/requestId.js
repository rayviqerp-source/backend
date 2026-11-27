import { randomBytes } from "node:crypto";
import { ServiceRequest } from "../models/serviceRequest.model.js";

/** Generate a unique, backend-owned request id with a short collision check. */
export async function nextRequestId() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const year = new Date().getUTCFullYear();
    const suffix = randomBytes(5).toString("hex").toUpperCase();
    const candidate = `SRV-${year}-${suffix}`;
    const exists = await ServiceRequest.exists({ requestId: candidate });
    if (!exists) return candidate;
  }
  throw new Error("Could not generate a unique service request id.");
}
