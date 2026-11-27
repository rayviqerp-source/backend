import { Router } from "express";
import {
  adminDashboard,
  assignEngineer,
  createRequest,
  findNearestEngineers,
  getRequest,
  listMyJobs,
  listRequests,
  oemDashboard,
  requestOverview,
  submitReport,
  updateJobStatus,
  updateStatus,
} from "../controllers/serviceRequest.controller.js";
import { authenticate, requireRole } from "../../../middleware/auth.js";
import {
  emailAddress,
  numberInRange,
  optionalString,
  oneOf,
  phoneNumber,
  requiredString,
  validate,
} from "../../../middleware/validate.js";
import { forbiddenProblem } from "../../../utils/problem.js";
import { ENGINEER_JOB_STATUSES, SERVICE_STATUSES } from "../services/statusMachine.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const serviceRequestRouter = Router();

/** Clients may never supply a company id or a createdBy value. */
const createRules = {
  customerName: requiredString("Customer name", { min: 2, max: 120 }),
  customerPhone: phoneNumber("Customer phone"),
  customerEmail: emailAddress("Customer email"),
  inverterBrand: requiredString("Inverter brand", { min: 2, max: 80 }),
  inverterModel: requiredString("Inverter model", { min: 1, max: 80 }),
  address: requiredString("Address", { min: 5, max: 300 }),
  city: requiredString("City", { min: 2, max: 80 }),
  state: requiredString("State", { min: 2, max: 80 }),
  pincode: requiredString("Pincode", { min: 3, max: 12 }),
  latitude: numberInRange("Latitude", { min: -90, max: 90 }),
  longitude: numberInRange("Longitude", { min: -180, max: 180 }),
  /* Coordinates must be supplied together — a lone value would be invalid. */
  coordinates: (_value, payload) => {
    const hasLat = payload.latitude !== undefined && payload.latitude !== null && payload.latitude !== "";
    const hasLng = payload.longitude !== undefined && payload.longitude !== null && payload.longitude !== "";
    return hasLat === hasLng ? null : "Latitude and longitude must be provided together.";
  },
  issueDescription: requiredString("Issue description", { min: 10, max: 3000 }),
  oemCompanyId: (value) =>
    value === undefined ? null : "oemCompanyId is assigned from the authenticated session.",
  createdBy: (value) =>
    value === undefined ? null : "createdBy is assigned from the authenticated session.",
  attachments: (value) => {
    if (value === undefined || value === null) return null;
    if (!Array.isArray(value)) return "Attachments must be an array of URLs.";
    if (value.length > 20) return "At most 20 attachments are allowed.";
    if (
      value.some(
        (item) =>
          typeof item !== "string" ||
          !/^(https?:\/\/|\/|data:image\/)/i.test(item.trim()),
      )
    ) {
      return "Every attachment must be a URL or a reference path.";
    }
    return null;
  },
};

/**
 * OEM callers need a company id in their token. Legacy OEM accounts have
 * none and are denied with an explicit message instead of being guessed.
 */
function requireOemIdentity(req, _res, next) {
  if (req.auth?.role === "oem" && !req.auth.oemCompanyId) {
    return next(
      forbiddenProblem(
        "This OEM account has no company identity. Migrate the account before creating service requests.",
        req.originalUrl,
      ),
    );
  }
  return next();
}

serviceRequestRouter.use(authenticate);

/** Dashboard summaries — Admin / OEM only. */
serviceRequestRouter.get("/dashboard/admin", requireRole("admin"), asyncHandler(adminDashboard));
serviceRequestRouter.get(
  "/dashboard/oem",
  requireRole("oem"),
  requireOemIdentity,
  asyncHandler(oemDashboard),
);

/** Compact request overview for dashboards (Admin all, OEM own company). */
serviceRequestRouter.get(
  "/requests/overview",
  requireRole("oem", "admin"),
  requireOemIdentity,
  asyncHandler(requestOverview),
);

/** OEM creates a request for its own company (id taken from JWT). */
serviceRequestRouter.post(
  "/requests",
  requireRole("oem"),
  requireOemIdentity,
  validate(createRules),
  asyncHandler(createRequest),
);

/** Admin sees all; OEM sees only its own company. */
serviceRequestRouter.get(
  "/requests",
  requireRole("oem", "admin"),
  requireOemIdentity,
  asyncHandler(listRequests),
);

/** Engineer sees only jobs assigned to their authenticated User ID. */
serviceRequestRouter.get(
  "/requests/my-jobs",
  requireRole("engineer"),
  asyncHandler(listMyJobs),
);

serviceRequestRouter.get(
  "/requests/:requestId",
  requireRole("oem", "admin"),
  requireOemIdentity,
  asyncHandler(getRequest),
);

/** Admin-only proximity search and manual assignment. */
serviceRequestRouter.get(
  "/requests/:requestId/nearest-engineers",
  requireRole("admin"),
  asyncHandler(findNearestEngineers),
);

serviceRequestRouter.post(
  "/requests/:requestId/assign",
  requireRole("admin"),
  validate({ engineerUserId: requiredString("Engineer user id", { min: 2, max: 120 }) }),
  asyncHandler(assignEngineer),
);

/** Assigned engineer submits / updates the repair report (photos uploaded here). */
serviceRequestRouter.put(
  "/requests/:requestId/report",
  requireRole("engineer"),
  validate({
    engineerUserId: (value) =>
      value === undefined ? null : "The engineer is taken from the authenticated session.",
    assignedEngineerId: (value) =>
      value === undefined ? null : "The engineer is taken from the authenticated session.",
  }),
  asyncHandler(submitReport),
);

/** Only the assigned engineer drives the job workflow. */
serviceRequestRouter.patch(
  "/requests/:requestId/job-status",
  requireRole("engineer"),
  validate({
    status: oneOf("Status", ENGINEER_JOB_STATUSES),
    remarks: optionalString("Remarks", { max: 1000 }),
    engineerUserId: (value) =>
      value === undefined ? null : "The engineer is taken from the authenticated session.",
    assignedEngineerId: (value) =>
      value === undefined ? null : "The engineer is taken from the authenticated session.",
  }),
  asyncHandler(updateJobStatus),
);

/** Only Admin changes the intake status. */
serviceRequestRouter.patch(
  "/requests/:requestId/status",
  requireRole("admin"),
  validate({
    status: oneOf("Status", SERVICE_STATUSES),
    remarks: optionalString("Remarks", { max: 1000 }),
  }),
  asyncHandler(updateStatus),
);
