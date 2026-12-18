import { ServiceRequest } from "../models/serviceRequest.model.js";
import { EngineerPresence } from "../../../models/engineerPresence.model.js";
import { EngineerProfile } from "../models/engineerProfile.model.js";
import { OemCompany } from "../../../models/oemCompany.model.js";
import { User } from "../../../models/user.model.js";
import { findDemoIdentity } from "../../../data/demoIdentities.js";
import { uploadRepairPhoto } from "../../../config/cloudinary.js";
import { nextRequestId } from "../services/requestId.js";
import {
  canTransition,
  canRejectOffer,
  STATUS_TRANSITIONS,
  ACTIVE_JOB_STATUSES,
  TERMINAL_JOB_STATUSES,
  SERVICE_STATUSES,
} from "../services/statusMachine.js";
import { nearestEngineers, staleBefore } from "../services/nearestEngineers.js";
import { activeJobCounts, recommendedEngineers } from "../services/matching.js";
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
    equipmentType: doc.equipmentType ?? "inverter",
    priority: doc.priority ?? "medium",
    requiredSkills: doc.requiredSkills ?? [],
    preferredServiceDate: doc.preferredServiceDate ?? null,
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
    oemCompanyName: null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** Resolve an engineer id to a display name (registered user or demo persona). */
async function engineerName(id) {
  if (!id) return null;
  if (OBJECT_ID.test(id)) {
    const user = await User.findById(id).select("name").lean();
    if (user?.name) return user.name;
  }
  return findDemoIdentity(String(id))?.name ?? null;
}

/**
 * Resolve assigned-engineer names and OEM company names for a batch of
 * documents with two queries instead of two per row.
 */
async function viewsWithDetails(docs) {
  const engineerIds = [...new Set(docs.map((doc) => doc.assignedEngineerId).filter(Boolean))];
  const companyIds = [...new Set(docs.map((doc) => doc.oemCompanyId).filter(Boolean))];

  const [users, companies] = await Promise.all([
    User.find({ _id: { $in: engineerIds.filter((id) => OBJECT_ID.test(String(id))) } })
      .select("name")
      .lean(),
    OemCompany.find({ companyId: { $in: companyIds } }).select("companyId name").lean(),
  ]);

  const engineerById = new Map(users.map((user) => [String(user._id), user.name]));
  const companyById = new Map(companies.map((company) => [company.companyId, company.name]));

  return docs.map((doc) => {
    const view = toView(doc);
    view.assignedEngineerName = doc.assignedEngineerId
      ? (engineerById.get(String(doc.assignedEngineerId)) ??
        findDemoIdentity(String(doc.assignedEngineerId))?.name ??
        null)
      : null;
    view.oemCompanyName = companyById.get(doc.oemCompanyId) ?? null;
    return view;
  });
}

/** View with the assigned engineer's name resolved. */
async function viewWithEngineer(doc) {
  const [view] = await viewsWithDetails([doc.toObject ? doc.toObject() : doc]);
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
    equipmentType: body.equipmentType ? String(body.equipmentType).trim() : "inverter",
    priority: body.priority ? String(body.priority).trim() : "medium",
    requiredSkills: Array.isArray(body.requiredSkills)
      ? body.requiredSkills.map((skill) => String(skill).trim()).filter(Boolean)
      : [],
    ...(body.preferredServiceDate ? { preferredServiceDate: new Date(body.preferredServiceDate) } : {}),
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
  /* OEM request tracking: clients filter by status/priority; honour it on the
     server so pagination totals match the visible rows. */
  if (req.query.status) filter.status = String(req.query.status).trim();
  if (req.query.priority) filter.priority = String(req.query.priority).trim();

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

  const views = await viewsWithDetails(docs);
  return res.json({
    count: docs.length,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    requests: isAdmin ? views : views.map(maskUnforwardedReport),
  });
}

/** GET /api/service/requests/:requestId — 404 when not accessible. */
export async function getRequest(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  if (req.auth.role !== "admin" && doc.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }

  const view = await viewWithEngineer(doc);
  /* The OEM receives the report only after RAYVIQ forwards it. */
  return res.json(req.auth.role === "admin" ? view : maskUnforwardedReport(view));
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

/** Statuses that must never be offered a new assignment. */
const NON_ASSIGNABLE_STATUSES = ["pending", "more_info_required", "rejected", "suspended"];

/**
 * Enrich presence rows with the engineer's identity, skills, rating and
 * workload so the admin can choose without opening another page.
 */
async function enrichEngineerRows(rows) {
  const ids = rows.map((row) => row.engineerUserId);
  const [profiles, users, counts] = await Promise.all([
    EngineerProfile.find({ engineerUserId: { $in: ids } }).lean(),
    User.find({ _id: { $in: ids.filter((id) => OBJECT_ID.test(String(id))) } })
      .select("name")
      .lean(),
    activeJobCounts(),
  ]);
  const profileById = new Map(profiles.map((profile) => [profile.engineerUserId, profile]));
  const nameById = new Map(users.map((user) => [String(user._id), user.name]));

  return rows.map((row) => {
    const profile = profileById.get(row.engineerUserId);
    return {
      ...row,
      name:
        nameById.get(row.engineerUserId) ??
        findDemoIdentity(row.engineerUserId)?.name ??
        row.engineerUserId,
      city: profile?.city ?? null,
      state: profile?.state ?? null,
      skills: profile?.skills ?? [],
      brandsServiced: profile?.brandsServiced ?? [],
      rating: profile?.rating ?? 0,
      completedJobs: profile?.completedJobs ?? 0,
      verificationStatus: profile?.verificationStatus ?? "unverified",
      activeJobs: counts.get(row.engineerUserId) ?? 0,
      maxConcurrentJobs: profile?.maxConcurrentJobs ?? 3,
    };
  });
}

/**
 * GET /api/service/requests/:requestId/nearest-engineers — Admin only.
 * `?verifiedOnly=true` keeps only Super Admin approved engineers (legacy
 * engineers without a profile stay visible otherwise).
 */
export async function findNearestEngineers(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);

  if (doc.latitude == null || doc.longitude == null) {
    throw unprocessableProblem(
      "This service request has no GPS coordinates for a proximity search.",
      req.originalUrl,
    );
  }

  const nearest = await nearestEngineers(doc.latitude, doc.longitude);
  let engineers = await enrichEngineerRows(nearest);

  engineers = engineers.filter(
    (engineer) => !NON_ASSIGNABLE_STATUSES.includes(engineer.verificationStatus),
  );
  if (req.query.verifiedOnly === "true") {
    engineers = engineers.filter((engineer) => engineer.verificationStatus === "verified");
  }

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

  /* Super Admin verification gates assignment. A profile that exists but is
     pending/rejected cannot be sent on a job; legacy engineers with no profile
     remain assignable so existing deployments keep working. */
  const profile = await EngineerProfile.findOne({ engineerUserId })
    .select("verificationStatus")
    .lean();
  if (profile && profile.verificationStatus !== "verified") {
    throw unprocessableProblem(
      `This engineer is not verified by Super Admin (status: ${profile.verificationStatus}).`,
      req.originalUrl,
      "engineer_not_verified",
    );
  }

  const previousId = doc.assignedEngineerId;
  const at = new Date();
  const needsStatus = doc.status === "submitted" || doc.status === "under_review";
  const updated = await ServiceRequest.findOneAndUpdate(
    { requestId: doc.requestId, __v: doc.__v },
    {
      $set: {
        assignedEngineerId: engineerUserId,
        assignedBy: req.auth.subject,
        assignedAt: at,
        /* Assign in one atomic write: no window where an engineer is assigned
           but the request still reads "under_review". */
        ...(needsStatus ? { status: "assigned" } : {}),
      },
      $push: {
        assignmentHistory: {
          engineerUserId,
          previousEngineerUserId: previousId ?? undefined,
          assignedBy: req.auth.subject,
          assignedAt: at,
          action: previousId ? "reassigned" : "assigned",
        },
        ...(needsStatus
          ? {
              timeline: {
                at,
                fromStatus: doc.status,
                status: "assigned",
                remarks: previousId ? "Engineer reassigned by admin" : "Engineer assigned by admin",
                actor: req.auth.name || req.auth.subject,
                actorUserId: req.auth.subject,
                actorRole: "admin",
              },
            }
          : {}),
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
          /* Restore the intake status too — never leave "assigned" with no
             engineer on a failed presence write. */
          status: doc.status,
          timeline: doc.timeline ?? [],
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
  const fromStatus = doc.status;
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
    /* Every (re)submission goes back to the RAYVIQ review queue. */
    reviewStatus: "submitted",
    reviewedBy: undefined,
    reviewedAt: undefined,
    reviewRemarks: undefined,
    forwardedAt: undefined,
  };

  /* The report hands the job to RAYVIQ for review — never straight to the OEM. */
  if (["accepted", "on_the_way", "reached_location", "work_in_progress", "in_progress"].includes(fromStatus)) {
    doc.status = "report_submitted";
    doc.timeline.push({
      at: now,
      fromStatus,
      status: "report_submitted",
      remarks: "Service report submitted for RAYVIQ review",
      actor: req.auth.name || req.auth.subject,
      actorUserId: engineerUserId,
      actorRole: "engineer",
    });
  }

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

/** Statuses that still need an assignment or intake decision. */
const PENDING_REQUEST_STATUSES = ["submitted", "under_review"];

/** GET /api/service/dashboard/admin — Admin only, operational overview. */
export async function adminDashboard(_req, res) {
  const [
    totalOemCompanies,
    requests,
    totalEngineers,
    presence,
    pendingEngineerApprovals,
    pendingEngineers,
    attentionDocs,
  ] = await Promise.all([
    OemCompany.countDocuments({}),
    ServiceRequest.find({}).select("status").lean(),
    User.countDocuments({ role: "engineer" }),
    EngineerPresence.find({}).select("availability").lean(),
    EngineerProfile.countDocuments({ verificationStatus: "pending" }),
    EngineerProfile.find({ verificationStatus: "pending" })
      .sort({ submittedAt: 1 })
      .limit(5)
      .lean(),
    ServiceRequest.find({ status: { $in: PENDING_REQUEST_STATUSES } })
      .sort({ createdAt: 1 })
      .limit(5)
      .lean(),
  ]);

  const byAvailability = { available: 0, busy: 0, offline: 0 };
  for (const doc of presence) {
    if (Object.hasOwn(byAvailability, doc.availability)) byAvailability[doc.availability] += 1;
  }

  const counts = countByStatus(requests);
  const pendingServiceRequests = PENDING_REQUEST_STATUSES.reduce(
    (sum, status) => sum + (counts[status] ?? 0),
    0,
  );

  const attentionRequests = (await viewsWithDetails(attentionDocs)).map((view) => ({
    requestId: view.requestId,
    oemCompanyId: view.oemCompanyId,
    oemCompanyName: view.oemCompanyName,
    customerName: view.customerName,
    city: view.city,
    state: view.state,
    issueDescription: view.issueDescription,
    equipmentType: view.equipmentType,
    priority: view.priority,
    status: view.status,
    assignedEngineerId: view.assignedEngineerId,
    assignedEngineerName: view.assignedEngineerName,
    createdAt: view.createdAt,
  }));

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
    /* Operational attention queues. */
    pendingEngineerApprovals,
    pendingServiceRequests,
    pendingEngineers: pendingEngineers.map((profile) => ({
      engineerUserId: profile.engineerUserId,
      fullName: profile.fullName,
      city: profile.city,
      state: profile.state,
      skills: profile.skills ?? [],
      submittedAt: profile.submittedAt ?? profile.createdAt,
      verificationStatus: profile.verificationStatus,
    })),
    attentionRequests,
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
  if (req.query.status) filter.status = String(req.query.status).trim();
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
  return applyEngineerStatus(req, res, to, remarks);
}

/** Shared implementation for manual status changes and the accept shortcut. */
async function applyEngineerStatus(req, res, to, remarks) {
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

/* ---------------- Phase 9b — report review & forwarding to OEM ---------------- */

/**
 * An OEM only receives a report after the RAYVIQ Super Admin forwards it.
 * Reports without a reviewStatus predate the workflow and stay visible.
 */
function maskUnforwardedReport(view) {
  const report = view.report;
  if (report?.reviewStatus && !["forwarded", "approved"].includes(report.reviewStatus)) {
    return { ...view, report: null, reportPendingReview: true };
  }
  return view;
}

/** GET /api/service/requests/reports — Admin report review queue. */
export async function listReports(req, res) {
  const filter = { report: { $ne: null } };
  if (req.query.reviewStatus) filter["report.reviewStatus"] = String(req.query.reviewStatus).trim();

  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limitRaw = Number.parseInt(String(req.query.limit ?? "50"), 10) || 50;
  const limit = Math.min(200, Math.max(1, limitRaw));

  const [docs, total] = await Promise.all([
    ServiceRequest.find(filter)
      .sort({ "report.submittedAt": -1 })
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
    requests: await viewsWithDetails(docs),
  });
}

/** GET /api/service/requests/my-reports — the assigned engineer's reports. */
export async function listMyReports(req, res) {
  const docs = await ServiceRequest.find({
    assignedEngineerId: req.auth.subject,
    report: { $ne: null },
  })
    .sort({ "report.submittedAt": -1 })
    .limit(100)
    .lean();

  return res.json({ count: docs.length, requests: await viewsWithDetails(docs) });
}

/**
 * PATCH /api/service/requests/:requestId/report-review — Admin only.
 * `forward` sends the report to the OEM (request completed); `rework` returns
 * it to the engineer with a required reason.
 */
export async function reviewReport(req, res) {
  const decision = String(req.body?.decision ?? "").trim().toLowerCase();
  const remarks = String(req.body?.remarks ?? "").trim();
  if (!["forward", "rework"].includes(decision)) {
    throw unprocessableProblem("decision must be 'forward' or 'rework'.", req.originalUrl);
  }
  if (decision === "rework" && !remarks) {
    throw unprocessableProblem("A rework reason is required.", req.originalUrl);
  }

  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);
  if (!doc.report) throw unprocessableProblem("This request has no submitted report.", req.originalUrl);

  const now = new Date();
  const fromStatus = doc.status;
  const nextStatus = decision === "forward" ? "completed" : "in_progress";

  const updated = await ServiceRequest.findOneAndUpdate(
    { requestId: doc.requestId, __v: doc.__v },
    {
      $set: {
        "report.reviewStatus": decision === "forward" ? "forwarded" : "needs_rework",
        "report.reviewedBy": req.auth.subject,
        "report.reviewedAt": now,
        "report.reviewRemarks": remarks,
        ...(decision === "forward" ? { "report.forwardedAt": now } : {}),
        status: nextStatus,
      },
      $push: {
        timeline: {
          at: now,
          fromStatus,
          status: nextStatus,
          remarks:
            decision === "forward"
              ? `Service report forwarded to OEM${remarks ? `: ${remarks}` : ""}`
              : `Service report sent back for rework: ${remarks}`,
          actor: req.auth.name || req.auth.subject,
          actorUserId: req.auth.subject,
          actorRole: "admin",
        },
      },
      $inc: { __v: 1 },
    },
    { new: true },
  );
  if (!updated) {
    throw conflictProblem("This request was changed by another user; retry.", req.originalUrl);
  }

  return res.json(await viewWithEngineer(updated));
}

/* ---------------- Phase 9 — ranked matching & offer response ---------------- */

/**
 * GET /api/service/requests/:requestId/recommended-engineers
 * Super Admin only. Ranks available engineers by technical skill,
 * availability, workload and distance (see services/matching.js).
 */
export async function recommendEngineers(req, res) {
  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId }).lean();
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);
  if (req.auth.role !== "admin" && doc.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }

  const engineers = await recommendedEngineers(doc, {
    limit: req.query.limit,
    verifiedOnly: req.query.verifiedOnly === "true",
    requiredSkills: req.query.skills
      ? String(req.query.skills)
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      : [],
  });

  return res.json({ requestId: doc.requestId, count: engineers.length, engineers });
}

/** POST /api/service/requests/:requestId/accept — assigned engineer accepts. */
export async function acceptOffer(req, res) {
  const remarks = String(req.body?.remarks ?? "").trim();
  return applyEngineerStatus(req, res, "accepted", remarks);
}

/**
 * POST /api/service/requests/:requestId/reject-offer — assigned engineer declines.
 * Returns the request to `under_review`, clears the assignment and releases the
 * engineer so a Super Admin can reassign it (fallback path).
 */
export async function rejectOffer(req, res) {
  const engineerUserId = req.auth.subject;
  const reason = String(req.body?.reason ?? req.body?.remarks ?? "").trim();
  if (!reason) {
    throw unprocessableProblem("A rejection reason is required.", req.originalUrl);
  }

  const doc = await ServiceRequest.findOne({ requestId: req.params.requestId });
  if (!doc) throw notFoundProblem("Service request not found.", req.originalUrl);
  if (doc.assignedEngineerId !== engineerUserId) {
    throw notFoundProblem("Service request not found.", req.originalUrl);
  }
  if (!canRejectOffer(doc.status)) {
    throw conflictProblem(
      `An offer cannot be rejected from status "${doc.status}". Allowed only from "assigned".`,
      req.originalUrl,
    );
  }

  const at = new Date();
  const updated = await ServiceRequest.findOneAndUpdate(
    { requestId: doc.requestId, __v: doc.__v },
    {
      $set: {
        status: "under_review",
        assignedEngineerId: null,
        assignedBy: null,
        assignedAt: null,
      },
      $push: {
        assignmentHistory: {
          engineerUserId,
          previousEngineerUserId: null,
          assignedBy: req.auth.subject,
          assignedAt: at,
          action: "rejected_by_engineer",
        },
        timeline: {
          at,
          fromStatus: doc.status,
          status: "under_review",
          remarks: reason,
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

  const stillActive = await ServiceRequest.exists({
    assignedEngineerId: engineerUserId,
    requestId: { $ne: doc.requestId },
    status: { $in: ACTIVE_JOB_STATUSES },
  });
  if (!stillActive) {
    await EngineerPresence.updateOne(
      { engineerUserId },
      { $set: { availability: "available" } },
    );
  }

  return res.json(await viewWithEngineer(updated));
}
