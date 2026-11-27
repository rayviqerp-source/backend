import { createHash, randomBytes } from "node:crypto";
import { OemCompany } from "../models/oemCompany.model.js";
import { OemInvitation } from "../models/oemInvitation.model.js";
import { notFoundProblem, unprocessableProblem } from "../utils/problem.js";

/** Raw tokens are never stored — only this digest is. */
export function hashInvitationToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/** Server-generated, random and opaque — never derived from the name. */
async function nextCompanyId() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `OEM-${randomBytes(8).toString("hex").toUpperCase()}`;
    const exists = await OemCompany.exists({ companyId: candidate });
    if (!exists) return candidate;
  }
  throw new Error("Could not generate a unique OEM company id.");
}

function toView(doc) {
  return {
    companyId: doc.companyId,
    name: doc.name,
    status: doc.status,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** POST /api/oem-companies — Platform Admin only. */
export async function createCompany(req, res) {
  const company = await OemCompany.create({
    companyId: await nextCompanyId(),
    name: String(req.body.name).trim(),
    status: "active",
    createdBy: req.auth.subject || req.auth.name,
  });
  return res.status(201).json(toView(company));
}

/** GET /api/oem-companies — Platform Admin only. */
export async function listCompanies(_req, res) {
  const companies = await OemCompany.find().sort({ name: 1 }).lean();
  return res.json({ count: companies.length, companies: companies.map(toView) });
}

/** PATCH /api/oem-companies/:companyId/name — name only; id is immutable. */
export async function renameCompany(req, res) {
  const company = await OemCompany.findOne({ companyId: req.params.companyId });
  if (!company) {
    throw notFoundProblem("OEM company not found.", req.originalUrl);
  }
  company.name = String(req.body.name).trim();
  await company.save();
  return res.json(toView(company));
}

/** POST /api/oem-companies/:companyId/invitations — Admin only (router guard). */
export async function createInvitation(req, res) {
  const company = await OemCompany.findOne({
    companyId: req.params.companyId,
    status: "active",
  });
  if (!company) {
    throw notFoundProblem("Active OEM company not found.", req.originalUrl);
  }

  const role = String(req.body.role ?? "");
  if (!["oem_admin", "oem_service_manager", "oem_service_executive"].includes(role)) {
    throw unprocessableProblem("Only OEM employee roles can be invited.", req.originalUrl);
  }

  const token = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const invitation = await OemInvitation.create({
    companyId: company.companyId,
    email: String(req.body.email).trim().toLowerCase(),
    role,
    tokenHash: hashInvitationToken(token),
    expiresAt,
    used: false,
    createdBy: req.auth.subject || req.auth.name,
  });

  /* Raw token returned exactly once, for manual sharing by the Admin. */
  return res.status(201).json({
    companyId: invitation.companyId,
    email: invitation.email,
    role: invitation.role,
    token,
    expiresAt: invitation.expiresAt,
  });
}
