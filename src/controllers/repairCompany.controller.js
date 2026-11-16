import { ServicePartner } from "../models/servicePartner.model.js";
import { notFoundProblem } from "../utils/problem.js";

/**
 * GET /api/repair-companies
 *
 * The repair directory. Customers and service partners only ever see the
 * companies that are listed (active) and that actually offer repair work;
 * admins may include suspended companies with `?includeInactive=true`.
 */
export async function listCompanies(req, res) {
  const { q, city, serviceMode, includeInactive } = req.query;

  const filter = {};
  if (req.auth.role !== "admin" || includeInactive !== "true") {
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

  const { status, avgTurnaround, repairSpecialities, brandsServiced, serviceModes, rating } =
    req.body ?? {};

  if (status !== undefined) company.status = status;
  if (avgTurnaround !== undefined) company.avgTurnaround = avgTurnaround;
  if (repairSpecialities !== undefined) company.repairSpecialities = repairSpecialities;
  if (brandsServiced !== undefined) company.brandsServiced = brandsServiced;
  if (serviceModes !== undefined) company.serviceModes = serviceModes;
  if (rating !== undefined) company.rating = rating;

  await company.save();

  return res.json(toCompanyView(company.toObject()));
}

function toCompanyView(company) {
  return {
    companyId: company.partnerId,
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
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
