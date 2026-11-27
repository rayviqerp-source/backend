import { ServiceRequest } from "../models/serviceRequest.model.js";
import { EngineerPresence } from "../../../models/engineerPresence.model.js";
import { OemCompany } from "../../../models/oemCompany.model.js";
import { User } from "../../../models/user.model.js";
import { findDemoIdentity } from "../../../data/demoIdentities.js";
import { uploadRepairPhoto } from "../../../config/cloudinary.js";
import { nextRequestId } from "../services/requestId.js";
import {
  canTransition,
  STATUS_TRANSITIONS,
  ACTIVE_JOB_STATUSES,
  TERMINAL_JOB_STATUSES,
  SERVICE_STATUSES,
} from "../services/statusMachine.js";
import { nearestEngineers, staleBefore } from "../services/nearestEngineers.js";
import {
  conflictProblem,
  notFoundProblem,
  unprocessableProblem,
} from "../../../utils/problem.js";

/** Statuses where an engineer assignment is no longer active. */
const CLOSED_STATUSES = ["completed", "closed", "cancelled", "rejected"];

/** Public projection — no internal fields are exposed. */
function toView(doc) {
  return {
    requestId: doc.requestId,
    oemCompanyId: doc.oemCompanyId,
    customerName: doc.customerName,
    customerPhone: doc.customerPhone,
    customerEmail: doc.customerEmail || undefined,
    inverterBrand: doc.inverterBrand,
    inverterModel: doc.inverterModel || undefined,
    address: doc.address,
    city: doc.city,
    state: doc.state || undefined,
    pincode: doc.pincode || undefined,
    latitude: doc.latitude ?? undefined,
    longitude: doc.longitude ?? undefined,
    issueDescription: doc.issueDescription,
    attachments: doc.attachments ?? [],
    status: doc.status,
    timeline: doc.timeline ?? [],
    createdBy: doc.createdBy,
    assignedEngineerId: doc.assignedEngineerId ?? null,
    // Human-readable name of the assigned engineer (ID alone is not useful).
    assignedEngineerName: doc.assignedEngineerName ?? null,
    assignedBy: doc.assignedBy ?? null,
    assignedAt: doc.assignedAt ?? null,
    assignmentHistory: doc.assignmentHistory ?? [],
    report: doc.report ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** Resolve an engineer id to a display name (registered user or demo persona). */
async function engineerName(id) {
  if (!id) return null;
  if (/^[0-9a-fA-F]{24}$/.test(id)) {
    const user = await User.findById(id).select("name").lean();
    if (user?.name) return user.name;
  }
  return findDemoIdentity(String(id))?.name ?? null;
}

/** View with the assigned engineer's name resolved. */
async function viewWithEngineer(doc) {
  const view = toView(doc);
  view.assignedEngineerName = await engineerName(doc.assignedEngineerId);
  return view;
}

/** POST /api/service/requests — OEM only, tenant from JWT. */
export async function createRequest(req, res) {
  const oemCompanyId = req.auth.oemCompanyId;
  const actor = req.auth.name || req.auth.subject;
  const body = req.body ?? {};

  const doc = await ServiceRequest.create({
    requestId: await nextRequestId(),
    oemCompanyId,
    customerName: String(body.customerName).trim(),
    customerPhone: String(body.customerPhone).trim(),
    customerEmail: body.customerEmail ? String(body.customerEmail).trim().toLowerCase() : "",
    inverterBrand: String(body.inverterBrand).trim(),
    inverterModel: body.inverterModel ? String(body.inverterModel).trim() : "",
    address: String(body.address).trim(),
    city: String(body.city).trim(),
    state: body.state ? String(body.state).trim() : "",
    pincode: body.pincode ? String(body.pincode).trim() : "",
    ...(body.latitude !== undefined && body.latitude !== ""
      ? { latitude: Number(body.latitude) }
      : {}),
    ...(body.longitude !== undefined && body.longitude !== ""
      ? { longitude: Number(body.longitude) }
      : {}),
    issueDescription: String(body.issueDescription).trim(),
    attachments: Array.isArray(body.attachments) ? body.attachments.map(String) : [],
    status: "submitted",
    timeline: [
      {
        at: new Date(),
        fromStatus: null,
        status: "submitted",
        remarks: "Service request submitted",
        actor,
        actorRole: "oem",
      },
    ],
    createdBy: req.auth.subject,
  });

  return res.status(201).json(await viewWithEngineer(doc));
}

/** GET /api/service/requests — Admin sees all, OEM only its own company. */
export async function listRequests(req, res) {
  const isAdmin = req.auth.role === "admin";
  const filter = isAdmin ? {} : { oemCompanyId: req.auth.oemCompanyId };

  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limitRaw = Number.parseInt(String(req.query.limit ?? "50"), 10) || 50;
  const limit = Math.min(200, Math.max(1, limitRaw));

  const [docs, total] = await Promise.all([
    ServiceRequest.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ServiceRequest.countDocuments(filter),
  ]);

  return res.json({
    count: docs.length,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    requests: await Promise.all(docs.map(viewWithEngineer)),
  });
}

/** GET /api/service/requests/:requestId — 404 when not accessible. */
export async function getRequest(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  if (req.auth.role !== "admin" && doc.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }

  return res.json(await viewWithEngineer(doc));
}

/** PATCH /api/service/requests/:requestId/status — Admin only. */
export async function updateStatus(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  const from = doc.status;
  const to = String(req.body?.status ?? "").trim();
  if (!canTransition(from, to)) {
    throw conflictProblem(
      `Cannot move from "${from}" to "${to}". Allowed: ${
        (STATUS_TRANSITIONS[from] ?? []).join(", ") || "none"
      }.`,
      req.originalUrl,
    );
  }

  doc.status = to;
  doc.timeline.push({
    at: new Date(),
    fromStatus: from,
    status: to,
    remarks: String(req.body?.remarks ?? "").trim(),
    actor: req.auth.name || req.auth.subject,
    actorRole: "admin",
  });
  await doc.save();

  return res.json(await viewWithEngineer(doc));
}

/** GET /api/service/requests/:requestId/nearest-engineers — Admin only. */
export async function findNearestEngineers(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  if (doc.latitude == null || doc.longitude == null) {
    throw unprocessableProblem(
      "This service request has no GPS coordinates for a proximity search.",
      req.originalUrl,
    );
  }

  const engineers = await nearestEngineers(doc.latitude, doc.longitude);
  return res.json({
    requestId: doc.requestId,
    count: engineers.length,
    engineers,
  });
}

/** POST /api/service/requests/:requestId/assign — Admin only, manual assignment. */
export async function assignEngineer(req, res) {
  const engineerUserId = String(req.body?.engineerUserId ?? "").trim();
  if (!engineerUserId) {
    throw unprocessableProblem("Provide an engineer user id.", req.originalUrl);
  }
  if (engineerUserId === req.auth.subject) {
    throw unprocessableProblem("An engineer cannot assign themselves.", req.originalUrl);
  }

  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);
  if (CLOSED_STATUSES.includes(doc.status)) {
    throw unprocessableProblem("A closed request cannot be assigned.", req.originalUrl);
  }

  /* The engineer must be available with a recent, real location right now. */
  const eligible = await EngineerPresence.findOne({
    engineerUserId,
    availability: "available",
    latitude: { $ne: null, $exists: true },
    longitude: { $ne: null, $exists: true },
    locationUpdatedAt: { $gte: staleBefore() },
  });
  if (!eligible) {
    throw unprocessableProblem(
      "The engineer is not available or has no recent location.",
      req.originalUrl,
    );
  }

  const previousId = doc.assignedEngineerId;
  const at = new Date();
  const updated = await ServiceRequest.findOneAndUpdate(
    { requestId: doc.requestId, __v: doc.__v },
    {
      $set: {
        assignedEngineerId: engineerUserId,
        assignedBy: req.auth.subject,
        assignedAt: at,
      },
      $push: {
        assignmentHistory: {
          engineerUserId,
          previousEngineerUserId: previousId ?? undefined,
          assignedBy: req.auth.subject,
          assignedAt: at,
          action: previousId ? "reassigned" : "assigned",
        },
      },
      $inc: { __v: 1 },
    },
    { new: true },
  );

  /* Optimistic concurrency: a stale admin update loses with 409. */
  if (!updated) {
    throw conflictProblem("This request was changed by another admin; retry assignment.", req.originalUrl);
  }

  try {
    /* Busy is set only after the request assignment is committed. */
    await EngineerPresence.updateOne({ engineerUserId }, { $set: { availability: "busy" } });

    if (previousId && previousId !== engineerUserId) {
      const stillActive = await ServiceRequest.exists({
        assignedEngineerId: previousId,
        requestId: { $ne: doc.requestId },
        status: { $nin: CLOSED_STATUSES },
      });
      if (!stillActive) {
        await EngineerPresence.updateOne(
          { engineerUserId: previousId },
          { $set: { availability: "available" } },
        );
      }
    }
  } catch (error) {
    /* Compensate：restore the request if the presence writes fail. */
    await ServiceRequest.updateOne(
      { requestId: doc.requestId, __v: updated.__v },
      {
        $set: {
          assignedEngineerId: previousId ?? null,
          assignedBy: doc.assignedBy ?? null,
          assignedAt: doc.assignedAt ?? null,
          assignmentHistory: doc.assignmentHistory ?? [],
        },
        $inc: { __v: 1 },
      },
    );
    throw error;
  }

  return res.json(await viewWithEngineer(updated));
}

/** Repair photo limits — validated before any bytes reach Cloudinary. */
const MAX_REPAIR_PHOTOS = 5;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i;

/**
 * PUT /api/service/requests/:requestId/report — assigned engineer only.
 * Reuses the existing Cloudinary upload helper; only URL references are stored
 * on the request, never the image binaries.
 */
export async function submitReport(req, res) {
  const body = req.body ?? {};
  const engineerUserId = req.auth.subject;

  const diagnosis = String(body.diagnosis ?? "").trim();
  const workPerformed = String(body.workPerformed ?? "").trim();
  const finalRemarks = String(body.finalRemarks ?? "").trim();
  const completionDetails = String(body.completionDetails ?? "").trim();
  const partsReplaced =
    body.partsReplaced === undefined || body.partsReplaced === null
      ? ""
      : String(body.partsReplaced).trim();

  if (!diagnosis || !workPerformed || !finalRemarks || !completionDetails) {
    throw unprocessableProblem(
      "Diagnosis, work performed, final remarks and completion details are required.",
      req.originalUrl,
    );
  }

  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);
  if (doc.assignedEngineerId !== engineerUserId) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }
  if (TERMINAL_JOB_STATUSES.includes(doc.status) || doc.status === "cancelled" || doc.status === "rejected") {
    throw unprocessableProblem("A report cannot be changed after the job is finished.", req.originalUrl);
  }

  const rawPhotos = body.photos ?? [];
  if (!Array.isArray(rawPhotos) || rawPhotos.length > MAX_REPAIR_PHOTOS) {
    throw unprocessableProblem(
      `Provide at most ${MAX_REPAIR_PHOTOS} repair photos.`,
      req.originalUrl,
    );
  }

  const photos = [];
  for (const photo of rawPhotos) {
    const name = String(photo?.name ?? "").trim();
    const dataUrl = String(photo?.dataUrl ?? "").trim();
    if (!name || !ALLOWED_PHOTO_TYPES.test(dataUrl)) {
      throw unprocessableProblem(
        "Each photo needs a name and a JPEG, PNG, WebP or GIF data URL.",
        req.originalUrl,
      );
    }
    const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    if (!buffer.length || buffer.length > MAX_PHOTO_BYTES) {
      throw unprocessableProblem(
        "Each repair photo must be non-empty and at most 5 MB.",
        req.originalUrl,
      );
    }
    let stored;
    try {
      stored = await uploadRepairPhoto({ buffer, filename: name, customerId: engineerUserId });
    } catch {
      throw unprocessableProblem("The repair photo could not be stored.", req.originalUrl, "photo_upload_failed");
    }
    photos.push({ name, url: stored.url });
  }

  const now = new Date();
  doc.report = {
    engineerUserId,
    diagnosis,
    workPerformed,
    partsReplaced,
    finalRemarks,
    completionDetails,
    photos,
    submittedAt: doc.report?.submittedAt ?? now,
    updatedAt: now,
  };
  /* Older records predate required-field rules; validate only what we write. */
  await doc.save({ validateModifiedOnly: true });

  return res.json({
    ...(await viewWithEngineer(doc)),
    report: doc.report.toObject ? doc.report.toObject() : doc.report,
  });
}

/* ---------------- Phase 8 — dashboard summaries ---------------- */

/** Zero-initialised status map so "all supported statuses" always appears. */
function emptyStatusCounts() {
  return Object.fromEntries(SERVICE_STATUSES.map((status) => [status, 0]));
}

function countByStatus(requests) {
  const counts = emptyStatusCounts();
  for (const doc of requests) {
    if (Object.hasOwn(counts, doc.status)) counts[doc.status] += 1;
  }
  return counts;
}

/** Compact overview projection shared by Admin and OEM dashboards. */
async function toOverview(doc) {
  return {
    requestId: doc.requestId,
    customerName: doc.customerName,
    city: doc.city,
    inverterBrand: doc.inverterBrand,
    inverterModel: doc.inverterModel,
    status: doc.status,
    assignedEngineerId: doc.assignedEngineerId ?? null,
    assignedEngineerName: await engineerName(doc.assignedEngineerId),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** GET /api/service/dashboard/admin — Admin only. */
export async function adminDashboard(_req, res) {
  const [totalOemCompanies, requests, totalEngineers, presence] = await Promise.all([
    OemCompany.countDocuments({}),
    ServiceRequest.find({}).select("status").lean(),
    User.countDocuments({ role: "engineer" }),
    EngineerPresence.find({}).select("availability").lean(),
  ]);

  const byAvailability = { available: 0, busy: 0, offline: 0 };
  for (const doc of presence) {
    if (Object.hasOwn(byAvailability, doc.availability)) byAvailability[doc.availability] += 1;
  }

  const counts = countByStatus(requests);
  return res.json({
    totalOemCompanies,
    totalServiceRequests: requests.length,
    requestsByStatus: counts,
    totalEngineers,
    availableEngineers: byAvailability.available,
    busyEngineers: byAvailability.busy,
    offlineEngineers: byAvailability.offline,
    totalCompletedJobs: counts.completed,
    totalUnableToCompleteJobs: counts.unable_to_complete,
  });
}

/** GET /api/service/dashboard/oem — OEM only, tenant strictly from JWT. */
export async function oemDashboard(req, res) {
  const requests = await ServiceRequest.find({ oemCompanyId: req.auth.oemCompanyId })
    .select("status assignedEngineerId")
    .lean();
  const counts = countByStatus(requests);
  const assigned = requests.filter((r) => Boolean(r.assignedEngineerId)).length;

  return res.json({
    oemCompanyId: req.auth.oemCompanyId,
    totalRequests: requests.length,
    requestsByStatus: counts,
    activeRequests: requests.filter(
      (r) => !TERMINAL_JOB_STATUSES.includes(r.status) && !CLOSED_STATUSES.includes(r.status),
    ).length,
    completedRequests: counts.completed,
    unableToCompleteRequests: counts.unable_to_complete,
    assignedJobs: assigned,
    unassignedRequests: requests.length - assigned,
  });
}

/** GET /api/service/requests/overview — Admin all, OEM only its own company. */
export async function requestOverview(req, res) {
  const filter = req.auth.role === "admin" ? {} : { oemCompanyId: req.auth.oemCompanyId };
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limitRaw = Number.parseInt(String(req.query.limit ?? "50"), 10) || 50;
  const limit = Math.min(200, Math.max(1, limitRaw));

  const [docs, total] = await Promise.all([
    ServiceRequest.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ServiceRequest.countDocuments(filter),
  ]);

  return res.json({
    count: docs.length,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    requests: await Promise.all(docs.map(toOverview)),
  });
}

/** GET /api/service/requests/my-jobs — engineer sees only their active jobs. */
export async function listMyJobs(req, res) {
  const docs = await ServiceRequest.find({
    assignedEngineerId: req.auth.subject,
    status: { $in: ACTIVE_JOB_STATUSES },
  })
    .sort({ assignedAt: -1 })
    .lean();

  return res.json({ count: docs.length, jobs: await Promise.all(docs.map(viewWithEngineer)) });
}

/**
 * PATCH /api/service/requests/:requestId/job-status — assigned engineer only.
 * Identity comes from the JWT; no engineer id is accepted from the client.
 */
export async function updateJobStatus(req, res) {
  const to = String(req.body?.status ?? "").trim();
  const remarks = String(req.body?.remarks ?? "").trim();
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  if (doc.assignedEngineerId !== req.auth.subject) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }

  const from = doc.status;
  if (!canTransition(from, to)) {
    throw conflictProblem(
      `Cannot move from "${from}" to "${to}". Allowed: ${
        (STATUS_TRANSITIONS[from] ?? []).join(", ") || "none"
      }.`,
      req.originalUrl,
    );
  }

  const updated = await ServiceRequest.findOneAndUpdate(
    { requestId: doc.requestId, __v: doc.__v },
    {
      $set: { status: to },
      $push: {
        timeline: {
          at: new Date(),
          fromStatus: from,
          status: to,
          remarks,
          actor: req.auth.name || req.auth.subject,
          actorUserId: req.auth.subject,
          actorRole: "engineer",
        },
      },
      $inc: { __v: 1 },
    },
    { new: true },
  );
  if (!updated) {
    throw conflictProblem("This job was changed by another user; retry.", req.originalUrl);
  }

  /* Availability follows active assignments, never a single job in isolation. */
  if (TERMINAL_JOB_STATUSES.includes(to)) {
    const stillActive = await ServiceRequest.exists({
      assignedEngineerId: req.auth.subject,
      requestId: { $ne: doc.requestId },
      status: { $in: ACTIVE_JOB_STATUSES },
    });
    if (!stillActive) {
      await EngineerPresence.updateOne(
        { engineerUserId: req.auth.subject },
        { $set: { availability: "available" } },
      );
    }
  }

  return res.json(await viewWithEngineer(updated));
}
