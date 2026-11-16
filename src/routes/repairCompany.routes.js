import { Router } from "express";
import {
  getCompany,
  listCompanies,
  updateCompany,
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

/** Repair directory — visible to every authenticated role. */
repairCompanyRouter.get("/", authenticate, asyncHandler(listCompanies));
repairCompanyRouter.get("/:companyId", authenticate, asyncHandler(getCompany));

/** Platform management of the repair directory. */
repairCompanyRouter.patch(
  "/:companyId",
  authenticate,
  requireRole("admin"),
  validate({
    status: oneOf("Status", ["active", "inactive"]),
    avgTurnaround: optionalString("Turnaround"),
    rating: numberInRange("Rating", { min: 0, max: 5 }),
  }),
  asyncHandler(updateCompany),
);
