import { ServicePartner } from "../models/servicePartner.model.js";
import { forbiddenProblem, notFoundProblem } from "../utils/problem.js";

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
