import { RepairRequest, REPAIR_REQUEST_TRANSITIONS } from "../models/repairRequest.model.js";
import { ServicePartner } from "../models/servicePartner.model.js";
import { Customer } from "../models/customer.model.js";
import {
  conflictProblem,
  forbiddenProblem,
  notFoundProblem,
  unprocessableProblem,
} from "../utils/problem.js";

const ADMIN_ROLES = ["admin"];
const PRODUCT_TYPE_LABELS = {
  inverter: "Inverter",
  battery: "Battery",
  other: "Other equipment",
};

/**
 * GET /api/repair-requests
 *
 * The list is always scoped by the caller's role:
 *   - customer → their own requests
 *   - vendor / engineer → the requests of their own repair company
 *   - admin → every request on the platform
 */
export async function listRequests(req, res) {
  const { status, companyId, customerId, limit = 50, page = 1 } = req.query;

  const filter = scopeFilter(req);

  if (status) filter.status = status;
  if (companyId) {
    if (req.auth.role !== "admin" && req.auth.role !== "customer") {
      // A vendor may only narrow the list to their own company.
      if (companyId !== req.auth.companyId) {
        throw forbiddenProblem("You can only list requests for your own company.", req.originalUrl);
      }
    }
    filter.companyId = companyId;
  }
  if (customerId) {
    if (req.auth.role !== "admin" && req.auth.role !== "vendor" && req.auth.role !== "engineer") {
      if (customerId !== req.auth.customerId) {
        throw forbiddenProblem("You can only list your own requests.", req.originalUrl);
      }
    }
    filter.customerId = customerId;
  }

  const perPage = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const currentPage = Math.max(Number(page) || 1, 1);

  const [requests, total] = await Promise.all([
    RepairRequest.find(filter)
      .sort({ createdAt: -1 })
      .skip((currentPage - 1) * perPage)
      .limit(perPage)
      .lean(),
    RepairRequest.countDocuments(filter),
  ]);

  return res.json({
    count: requests.length,
    total,
    page: currentPage,
    totalPages: Math.max(1, Math.ceil(total / perPage)),
    requests: requests.map(toRequestView),
  });
}

/** GET /api/repair-requests/:requestId */
export async function getRequest(req, res) {
  const request = await RepairRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!request) {
    throw notFoundProblem(`No repair request with id "${req.params.requestId}".`, req.originalUrl);
  }
  assertCanView(req, request);
  return res.json(toRequestView(request));
}

/**
 * POST /api/repair-requests
 *
 * Customers raise a repair request against one repair company. The company
 * receives it as `pending` and decides whether to take the job.
 */
export async function createRequest(req, res) {
  const body = req.body ?? {};
  const company = await ServicePartner.findOne({ partnerId: body.companyId }).lean();

  if (!company) {
    throw unprocessableProblem(
      `No repair company with id "${body.companyId}".`,
      req.originalUrl,
      "unknown_company",
    );
  }
  if (company.status !== "active") {
    throw unprocessableProblem(
      "This repair company is not accepting requests right now.",
      req.originalUrl,
      "company_not_accepting",
    );
  }

  const customer = await Customer.findOne({ customerId: req.auth.customerId }).lean();
  if (!customer) {
    throw unprocessableProblem("Your customer account could not be found.", req.originalUrl, "unknown_customer");
  }

  const now = new Date();
  const ref = await nextRef(now);
  const requestId = `RPR-${Date.now().toString(36).toUpperCase()}`;

  const request = await RepairRequest.create({
    requestId,
    ref,
    customerId: req.auth.customerId,
    companyId: company.partnerId,
    status: "pending",
    contact: {
      name: body.contact.name,
      phone: body.contact.phone,
      company: body.contact.company ?? "",
      email: body.contact.email,
      address: body.contact.address,
      city: body.contact.city,
      state: body.contact.state ?? customer.state,
      pincode: body.contact.pincode ?? customer.pincode,
    },
    inverter: {
      productType: body.inverter.productType ?? "inverter",
      brand: body.inverter.brand,
      model: body.inverter.model,
      capacityKw: body.inverter.capacityKw,
      category: body.inverter.category,
      serialNumber: body.inverter.serialNumber,
      yearOfInstallation: body.inverter.yearOfInstallation,
    },
    problem: {
      category: body.problem.category,
      description: body.problem.description,
      errorCode: body.problem.errorCode,
    },
    serviceMode: body.serviceMode ?? "on_site",
    preferredDate: body.preferredDate ? new Date(body.preferredDate) : undefined,
    attachment: body.attachment,
    timeline: [
      {
        at: now,
        actor: customer.name,
        actorRole: "customer",
        type: "created",
        title: "Repair request raised",
        detail: `${PRODUCT_TYPE_LABELS[body.inverter.productType ?? "inverter"] ?? "Equipment"} · ${body.inverter.brand} — ${body.problem.category}`,
        toStatus: "pending",
      },
    ],
    auditTrail: [
      {
        at: now,
        actor: customer.name,
        actorRole: "customer",
        type: "created",
        title: "Repair request created",
        detail: `${company.name} · ${body.problem.category}`,
        toStatus: "pending",
      },
    ],
  });

  return res.status(201).json(toRequestView(request.toObject()));
}

/**
 * POST /api/repair-requests/:requestId/respond
 *
 * The repair company accepts or declines the request. Declining requires a
 * reason — the customer sees it on their tracker.
 */
export async function respondToRequest(req, res) {
  const request = await RepairRequest.findOne({ requestId: req.params.requestId });
  if (!request) {
    throw notFoundProblem(`No repair request with id "${req.params.requestId}".`, req.originalUrl);
  }

  assertCompanyOwns(req, request);

  const decision = req.body?.decision;
  if (decision !== "accepted" && decision !== "rejected") {
    throw unprocessableProblem(
      'Decision must be either "accepted" or "rejected".',
      req.originalUrl,
      "invalid_decision",
    );
  }

  const note = String(req.body?.note ?? "").trim();
  if (decision === "rejected" && !note) {
    throw unprocessableProblem(
      "A reason is required when declining a repair request.",
      req.originalUrl,
      "reason_required",
    );
  }

  const allowed = REPAIR_REQUEST_TRANSITIONS[request.status] ?? [];
  if (!allowed.includes(decision)) {
    throw conflictProblem(
      `A request that is "${request.status}" cannot be ${decision}.`,
      req.originalUrl,
    );
  }

  const now = new Date();
  const from = request.status;
  const company = await ServicePartner.findOne({ partnerId: request.companyId }).lean();

  request.status = decision;
  request.updatedAt = now;
  if (decision === "accepted") request.companyNote = note;
  if (decision === "rejected") request.rejectionReason = note;

  request.timeline.push({
    at: now,
    actor: req.auth.name ?? "Repair company",
    actorRole: req.auth.role,
    type: "status",
    title:
      decision === "accepted"
        ? `Request accepted by ${company?.name ?? "the repair company"}`
        : `Request declined by ${company?.name ?? "the repair company"}`,
    detail: note || undefined,
    fromStatus: from,
    toStatus: decision,
  });
  request.auditTrail.push({
    at: now,
    actor: req.auth.name ?? "Repair company",
    actorRole: req.auth.role,
    type: "status",
    title: decision === "accepted" ? "Repair request accepted" : "Repair request rejected",
    detail: note || company?.name,
    fromStatus: from,
    toStatus: decision,
  });

  await request.save();

  return res.json(toRequestView(request.toObject()));
}

/**
 * PATCH /api/repair-requests/:requestId/status
 *
 * Moves the request through the repair pipeline. Only legal transitions are
 * accepted — an illegal move is a 409, never a silent no-op.
 */
export async function updateStatus(req, res) {
  const request = await RepairRequest.findOne({ requestId: req.params.requestId });
  if (!request) {
    throw notFoundProblem(`No repair request with id "${req.params.requestId}".`, req.originalUrl);
  }

  const isAdmin = ADMIN_ROLES.includes(req.auth.role);
  if (!isAdmin) assertCompanyOwns(req, request);

  const to = req.body?.status;
  const allowed = REPAIR_REQUEST_TRANSITIONS[request.status] ?? [];
  if (!allowed.includes(to)) {
    throw conflictProblem(
      `A request that is "${request.status}" cannot move to "${to}". Allowed: ${
        allowed.join(", ") || "none"
      }.`,
      req.originalUrl,
    );
  }

  const note = String(req.body?.note ?? "").trim();
  const now = new Date();
  const from = request.status;

  request.status = to;
  request.updatedAt = now;
  if (to === "completed") request.completedAt = now;

  request.timeline.push({
    at: now,
    actor: req.auth.name ?? "System",
    actorRole: req.auth.role,
    type: to === "completed" ? "closure" : "status",
    title: to === "completed" ? "Repair completed" : `Status changed to ${to.replace(/_/g, " ")}`,
    detail: note || undefined,
    fromStatus: from,
    toStatus: to,
  });
  request.auditTrail.push({
    at: now,
    actor: req.auth.name ?? "System",
    actorRole: req.auth.role,
    type: "status",
    title: "Repair status changed",
    detail: `${from} → ${to}${note ? ` — ${note}` : ""}`,
    fromStatus: from,
    toStatus: to,
  });

  await request.save();

  return res.json(toRequestView(request.toObject()));
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function scopeFilter(req) {
  switch (req.auth.role) {
    case "customer":
      return { customerId: req.auth.customerId };
    case "vendor":
    case "engineer":
      return { companyId: req.auth.companyId };
    case "admin":
      return {};
    default:
      throw forbiddenProblem(
        `Role "${req.auth.role}" cannot access repair requests.`,
        req.originalUrl,
      );
  }
}

function assertCanView(req, request) {
  const role = req.auth.role;
  if (role === "admin") return;
  if (role === "customer" && request.customerId === req.auth.customerId) return;
  if (
    (role === "vendor" || role === "engineer") &&
    request.companyId === req.auth.companyId
  ) {
    return;
  }
  throw forbiddenProblem("You do not have access to this repair request.", req.originalUrl);
}

function assertCompanyOwns(req, request) {
  if (ADMIN_ROLES.includes(req.auth.role)) return;
  if (request.companyId !== req.auth.companyId) {
    throw forbiddenProblem(
      "This request belongs to another repair company.",
      req.originalUrl,
    );
  }
  if (req.auth.role !== "vendor") {
    throw forbiddenProblem(
      `Role "${req.auth.role}" cannot change repair requests.`,
      req.originalUrl,
    );
  }
}

/** Sequential, human-readable reference per calendar year: RPR-2026-0001. */
async function nextRef(now) {
  const year = now.getFullYear();
  const prefix = `RPR-${year}-`;
  const last = await RepairRequest.findOne({ ref: new RegExp(`^${prefix}\\d{4}$`) })
    .sort({ ref: -1 })
    .lean();
  const lastNumber = last ? Number(last.ref.slice(prefix.length)) : 0;
  return `${prefix}${String(lastNumber + 1).padStart(4, "0")}`;
}

function toRequestView(request) {
  return {
    requestId: request.requestId,
    ref: request.ref,
    customerId: request.customerId,
    companyId: request.companyId,
    status: request.status,
    contact: request.contact,
    inverter: request.inverter,
    problem: request.problem,
    serviceMode: request.serviceMode,
    preferredDate: request.preferredDate,
    attachment: request.attachment,
    companyNote: request.companyNote,
    rejectionReason: request.rejectionReason,
    completedAt: request.completedAt,
    timeline: request.timeline,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}
