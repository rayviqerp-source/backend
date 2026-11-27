import { createHash } from "node:crypto";

/**
 * Stable OEM company identity derived only from the company name already
 * stored on a registered workspace account. Clients never supply this ID.
 *
 * Same normalized company name -> same oemCompanyId, so users of one OEM
 * company share the value across sessions and registrations.
 */
export function normalizeCompanyName(name) {
  return String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function oemCompanyIdFor(name) {
  const normalized = normalizeCompanyName(name);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex");
  return `OEM-${digest.slice(0, 12).toUpperCase()}`;
}
