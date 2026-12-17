import { randomBytes } from "node:crypto";
import { ServicePartner } from "../models/servicePartner.model.js";
import { conflictProblem, forbiddenProblem, notFoundProblem } from "../utils/problem.js";

/** Server-generated partner id — never derived from the company name. */
async function nextPartnerId() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `SP-${randomBytes(6).toString("hex").toUpperCase()}`;
    if (!(await ServicePartner.exists({ partnerId: candidate }))) return candidate;
  }
  throw new Error("Could not generate a unique service partner id.");
}

/**
 * POST /api/repair-companies/register — vendor self-registration.
 *
 * Reuses the existing ServicePartner collection (the repair directory entry).
 * A new company starts `inactive` so a Super Admin must activate it before it
 * appears in the public directory; nothing is overwritten by the registration.
 */
export async function registerCompany(req, res) {
  const ownerUserId = req.auth.subject;
  const email = String(req.body.email ?? "").trim().toLowerCase();
  const existing = await ServicePartner.findOne({ ownerUserId }).lean();
  if (existing) {
    throw conflictProblem("This account has already registered a service company.", req.originalUrl);
  }

  const company = await ServicePartner.create({
    partnerId: await nextPartnerId(),
    name: String(req.body.name ?? "").trim(),
    contactName: String(req.body.contactName ?? req.auth.name ?? "").trim(),
    phone: String(req.body.phone ?? "").trim(),
    email,
    city: String(req.body.city ?? "").trim(),
    state: String(req.body.state ?? "").trim(),
    status: "inactive",
    since: new Date().toISOString().slice(0, 10),
    repairSpecialities: Array.isArray(req.body.repairSpecialities) ? req.body.repairSpecialities.map(String) : [],
    brandsServiced: Array.isArray(req.body.brandsServiced) ? req.body.brandsServiced.map(String) : [],
    serviceModes: Array.isArray(req.body.serviceModes) ? req.body.serviceModes.map(String) : [],
    ownerUserId,
  });

  return res.status(201).json(toCompanyView(company.toObject()));
}

/**
 * GET /api/repair-companies
 *
 * The repair directory is public — unauthenticated visitors may browse the
 * same active companies as signed-in users. Admins may additionally include
 * suspended companies with `?includeInactive=true`.
 */
export async function listCompanies(req, res) {
  const { q, city, serviceMode, includeInactive } = req.query;

  const filter = {};
  if (req.auth?.role !== "admin" || includeInactive !== "true") {
    filter.status = "active";
  }
  if (city) filter.city = new RegExp(`^${escapeRegExp(city)}$`, "i");
  if (serviceMode) filter.serviceModes = serviceMode;
  if (q) {
    const rx = new RegExp(escapeRegExp(String(q)), "i");
    filter.$or = [{ name: rx }, { city: rx }, { brandsServiced: rx }, { repairSpecialities: rx }];
  }

  const companies = await ServicePartner.find(filter)
    .sort({ rating: -1, name: 1 })
    .lean();

  return res.json({
    count: companies.length,
    companies: companies.map(toCompanyView),
  });
}

/** GET /api/repair-companies/:companyId */
export async function getCompany(req, res) {
  const company = await ServicePartner.findOne({ partnerId: req.params.companyId }).lean();
  if (!company) {
    throw notFoundProblem(`No repair company with id "${req.params.companyId}".`, req.originalUrl);
  }
  return res.json(toCompanyView(company));
}

/**
 * PATCH /api/repair-companies/:companyId  (admin only)
 *
 * Platform oversight of the repair directory — list, suspend or re-list a
 * company and correct its service attributes.
 */
export async function updateCompany(req, res) {
  const company = await ServicePartner.findOne({ partnerId: req.params.companyId });
  if (!company) {
    throw notFoundProblem(`No repair company with id "${req.params.companyId}".`, req.originalUrl);
  }

  const { status, avgTurnaround, repairSpecialities, brandsServiced, serviceModes, rating, logoUrl } =
    req.body ?? {};

  if (status !== undefined) company.status = status;
  if (avgTurnaround !== undefined) company.avgTurnaround = avgTurnaround;
  if (repairSpecialities !== undefined) company.repairSpecialities = repairSpecialities;
  if (brandsServiced !== undefined) company.brandsServiced = brandsServiced;
  if (serviceModes !== undefined) company.serviceModes = serviceModes;
  if (rating !== undefined) company.rating = rating;
  if (logoUrl !== undefined) company.logoUrl = logoUrl;

  await company.save();

  return res.json(toCompanyView(company.toObject()));
}

/**
 * PATCH /api/repair-companies/:companyId/logo  (owning vendor / admin)
 *
 * Saves the hosted logo reference after the image has been uploaded through
 * POST /api/uploads/logo. A vendor may only change its own company's logo.
 */
export async function updateCompanyLogo(req, res) {
  const company = await ServicePartner.findOne({ partnerId: req.params.companyId });
  if (!company) {
    throw notFoundProblem(`No repair company with id "${req.params.companyId}".`, req.originalUrl);
  }
  if (req.auth.role !== "admin" && req.auth.companyId !== req.params.companyId) {
    throw forbiddenProblem("You can only update your own company's logo.", req.originalUrl);
  }

  company.logoUrl = String(req.body.logoUrl ?? "").trim();
  await company.save();

  return res.json(toCompanyView(company.toObject()));
}

function toCompanyView(company) {
  return {
    companyId: company.partnerId,
    logoUrl: company.logoUrl || undefined,
    name: company.name,
    contactName: company.contactName,
    phone: company.phone,
    email: company.email,
    city: company.city,
    state: company.state,
    status: company.status,
    rating: company.rating,
    since: company.since,
    repairSpecialities: company.repairSpecialities ?? [],
    brandsServiced: company.brandsServiced ?? [],
    serviceModes: company.serviceModes ?? [],
    avgTurnaround: company.avgTurnaround ?? "",
    jobsCompleted: company.jobsCompleted ?? 0,
    image: company.image || undefined,
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
