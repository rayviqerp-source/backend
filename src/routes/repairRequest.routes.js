import { Router } from "express";
import {
  createRequest,
  getRequest,
  listRequests,
  respondToRequest,
  updateStatus,
} from "../controllers/repairRequest.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  emailAddress,
  isoDate,
  numberInRange,
  oneOf,
  optionalString,
  phoneNumber,
  requiredString,
  validate,
} from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const repairRequestRouter = Router();

/* Payload rules for a new repair request. */
const createRules = {
  companyId: requiredString("Repair company", { min: 2 }),
  "contact.name": requiredString("Contact name", { min: 2 }),
  "contact.phone": phoneNumber("Contact phone"),
  "contact.email": emailAddress("Contact email"),
  "contact.address": requiredString("Address", { min: 5 }),
  "contact.city": requiredString("City", { min: 2 }),
  "contact.state": optionalString("State", { max: 80 }),
  "contact.pincode": optionalString("Pincode", { max: 10 }),
  "inverter.productType": oneOf("Product type", ["inverter", "battery", "other"]),
  "inverter.brand": requiredString("Brand", { min: 2 }),
  "inverter.model": optionalString("Model", { max: 80 }),
  "inverter.capacityKw": numberInRange("Capacity", { min: 0, max: 1000 }),
  "inverter.category": optionalString("Inverter type", { max: 60 }),
  "inverter.serialNumber": optionalString("Serial number", { max: 80 }),
  "inverter.yearOfInstallation": optionalString("Year of installation", { max: 10 }),
  "problem.category": requiredString("Problem category", { min: 3 }),
  "problem.description": requiredString("Problem description", { min: 10, max: 2000 }),
  "problem.errorCode": optionalString("Error code", { max: 40 }),
  serviceMode: oneOf("Service mode", ["on_site", "workshop", "remote"]),
  preferredDate: isoDate("Preferred date"),
  "attachment.name": optionalString("Attachment name", { max: 200 }),
  "attachment.url": optionalString("Attachment url", { max: 500 }),
};

repairRequestRouter.use(authenticate);

/** Scoped list — customers see their own, vendors their company's. */
repairRequestRouter.get("/", asyncHandler(listRequests));

/** Customers raise the request. */
repairRequestRouter.post(
  "/",
  requireRole("customer"),
  validate(createRules),
  asyncHandler(createRequest),
);

repairRequestRouter.get("/:requestId", asyncHandler(getRequest));

/** The repair company accepts or declines. */
repairRequestRouter.post(
  "/:requestId/respond",
  requireRole("vendor", "admin"),
  validate({
    decision: oneOf("Decision", ["accepted", "rejected"]),
    note: optionalString("Note", { max: 1000 }),
  }),
  asyncHandler(respondToRequest),
);

/** The repair company (or an admin) moves the request along the pipeline. */
repairRequestRouter.patch(
  "/:requestId/status",
  requireRole("vendor", "admin"),
  validate({
    status: requiredString("Status", { min: 3 }),
    note: optionalString("Note", { max: 1000 }),
  }),
  asyncHandler(updateStatus),
);
