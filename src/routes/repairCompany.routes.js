import { Router } from "express";
import {
  getCompany,
  listCompanies,
  updateCompany,
  updateCompanyLogo,
} from "../controllers/repairCompany.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  numberInRange,
  oneOf,
  optionalString,
  validate,
} from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const repairCompanyRouter = Router();

/** Repair directory — public: guests browse vendors without signing in. */
repairCompanyRouter.get("/", asyncHandler(listCompanies));
repairCompanyRouter.get("/:companyId", asyncHandler(getCompany));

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
