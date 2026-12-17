import { Router } from "express";
import {
  getCompany,
  listCompanies,
  registerCompany,
  updateCompany,
  updateCompanyLogo,
} from "../controllers/repairCompany.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  emailAddress,
  numberInRange,
  oneOf,
  optionalString,
  requiredString,
  validate,
} from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const repairCompanyRouter = Router();

/** Repair directory — public: guests browse vendors without signing in. */
repairCompanyRouter.get("/", asyncHandler(listCompanies));
repairCompanyRouter.get("/:companyId", asyncHandler(getCompany));

/** Vendor self-registration — new inactive company pending Super Admin activation. */
repairCompanyRouter.post(
  "/register",
  authenticate,
  requireRole("vendor"),
  validate({
    name: requiredString("Company name", { min: 2, max: 150 }),
    contactName: optionalString("Contact name", { max: 120 }),
    phone: requiredString("Phone", { min: 7, max: 30 }),
    email: (value) => {
      if (value === undefined || value === null || String(value).trim() === "") {
        return "Email is required.";
      }
      return emailAddress("Email")(value);
    },
    city: requiredString("City", { min: 2, max: 80 }),
    state: requiredString("State", { min: 2, max: 80 }),
  }),
  asyncHandler(registerCompany),
);

/** A vendor (or admin) updates its own logo reference. */
repairCompanyRouter.patch(
  "/:companyId/logo",
  authenticate,
  requireRole("vendor", "admin"),
  validate({ logoUrl: optionalString("Logo URL", { max: 2_000_000 }) }),
  asyncHandler(updateCompanyLogo),
);

/** Platform management of the repair directory. */
repairCompanyRouter.patch(
  "/:companyId",
  authenticate,
  requireRole("admin"),
  validate({
    status: oneOf("Status", ["active", "inactive"]),
    avgTurnaround: optionalString("Turnaround"),
    rating: numberInRange("Rating", { min: 0, max: 5 }),
    logoUrl: optionalString("Logo URL", { max: 2_000_000 }),
  }),
  asyncHandler(updateCompany),
);
