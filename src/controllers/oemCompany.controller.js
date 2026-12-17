import { createHash, randomBytes } from "node:crypto";
import { OemCompany } from "../models/oemCompany.model.js";
import { OemInvitation } from "../models/oemInvitation.model.js";
import { conflictProblem, notFoundProblem, unprocessableProblem } from "../utils/problem.js";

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

/** Legacy records predate verificationStatus and were live, so they count as approved. */
export function effectiveVerificationStatus(company) {
  return company.verificationStatus ?? "approved";
}

function toView(doc) {
  return {
    companyId: doc.companyId,
    name: doc.name,
    status: doc.status,
    verificationStatus: effectiveVerificationStatus(doc),
    verificationRemarks: doc.verificationRemarks || undefined,
    verifiedAt: doc.verifiedAt ?? null,
    verifiedBy: doc.verifiedBy || undefined,
    contactPerson: doc.contactPerson || undefined,
    email: doc.email || undefined,
    phone: doc.phone || undefined,
    city: doc.city || undefined,
    state: doc.state || undefined,
    gstNumber: doc.gstNumber || undefined,
    businessDetails: doc.businessDetails || undefined,
    documents: doc.documents ?? [],
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** GET /api/oem-companies — Platform Admin only. */
export async function listCompanies(req, res) {
  const filter = {};
  if (req.query.verificationStatus) {
    const wanted = String(req.query.verificationStatus).trim();
    /* "approved" must also match legacy records without the field. */
    filter.$and =
      wanted === "approved"
        ? [{ $or: [{ verificationStatus: "approved" }, { verificationStatus: { $exists: false } }] }]
        : [{ verificationStatus: wanted }];
  }
  if (req.query.status) filter.status = String(req.query.status).trim();
  if (req.query.q) {
    const rx = new RegExp(escapeRegExp(String(req.query.q).trim()), "i");
    filter.$or = [{ name: rx }, { companyId: rx }, { contactPerson: rx }, { email: rx }, { city: rx }];
  }

  const companies = await OemCompany.find(filter).sort({ name: 1 }).lean();
  return res.json({ count: companies.length, companies: companies.map(toView) });
}

/** POST /api/oem-companies — Platform Admin only. Admin-created tenants are approved. */
export async function createCompany(req, res) {
  const company = await OemCompany.create({
    companyId: await nextCompanyId(),
    name: String(req.body.name).trim(),
    status: "active",
    verificationStatus: "approved",
    verifiedAt: new Date(),
    verifiedBy: req.auth.subject || req.auth.name,
    contactPerson: String(req.body.contactPerson ?? "").trim(),
    email: String(req.body.email ?? "").trim().toLowerCase(),
    phone: String(req.body.phone ?? "").trim(),
    city: String(req.body.city ?? "").trim(),
    state: String(req.body.state ?? "").trim(),
    gstNumber: String(req.body.gstNumber ?? "").trim(),
    businessDetails: String(req.body.businessDetails ?? "").trim(),
    createdBy: req.auth.subject || req.auth.name,
  });
  return res.status(201).json(toView(company));
}

/** GET /api/oem-companies/:companyId */
export async function getCompany(req, res) {
  const company = await OemCompany.findOne({ companyId: req.params.companyId }).lean();
  if (!company) throw notFoundProblem("OEM company not found.", req.originalUrl);
  return res.json(toView(company));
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

/** PATCH /api/oem-companies/:companyId — partner contact & business details. */
export async function updateCompany(req, res) {
  const company = await OemCompany.findOne({ companyId: req.params.companyId });
  if (!company) throw notFoundProblem("OEM company not found.", req.originalUrl);

  const fields = ["contactPerson", "phone", "city", "state", "gstNumber", "businessDetails"];
  for (const field of fields) {
    if (req.body[field] !== undefined) company[field] = String(req.body[field]).trim();
  }
  if (req.body.email !== undefined) {
    company.email = String(req.body.email).trim().toLowerCase();
  }
  if (req.body.documents !== undefined) {
    if (!Array.isArray(req.body.documents) || req.body.documents.length > 20) {
      throw unprocessableProblem("documents must be an array of at most 20 entries.", req.originalUrl);
    }
    company.documents = req.body.documents.map((document) => ({
      type: String(document?.type ?? "other").trim() || "other",
      name: String(document?.name ?? "").trim(),
      url: String(document?.url ?? "").trim(),
      uploadedAt: new Date(),
    }));
    if (company.documents.some((document) => !document.name || !document.url)) {
      throw unprocessableProblem("Each document needs a name and a URL.", req.originalUrl);
    }
  }
  await company.save();
  return res.json(toView(company));
}

/**
 * PATCH /api/oem-companies/:companyId/verification — Super Admin decision.
 * `decision`: approved | rejected | suspended. Rejection/suspension needs a
 * reason. A rejected/suspended company cannot raise service requests.
 */
export async function setCompanyVerification(req, res) {
  const decision = String(req.body?.decision ?? "").trim().toLowerCase();
  const remarks = String(req.body?.remarks ?? "").trim();
  if (!["approved", "rejected", "suspended"].includes(decision)) {
    throw unprocessableProblem("decision must be approved, rejected or suspended.", req.originalUrl);
  }
  if (decision !== "approved" && !remarks) {
    throw unprocessableProblem("A reason is required for this decision.", req.originalUrl);
  }

  const company = await OemCompany.findOne({ companyId: req.params.companyId });
  if (!company) throw notFoundProblem("OEM company not found.", req.originalUrl);
  if (decision === "suspended" && effectiveVerificationStatus(company) !== "approved") {
    throw conflictProblem("Only an approved OEM can be suspended.", req.originalUrl);
  }

  company.verificationStatus = decision;
  company.verificationRemarks = remarks;
  company.verifiedAt = new Date();
  company.verifiedBy = req.auth.subject || req.auth.name;
  /* Keep the tenant status in step with the onboarding decision. */
  company.status = decision === "approved" ? "active" : "suspended";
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
  if (effectiveVerificationStatus(company) !== "approved") {
    throw unprocessableProblem("The OEM company must be approved before inviting users.", req.originalUrl);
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
