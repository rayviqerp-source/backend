import { Router } from "express";
import {
  createCompany,
  createInvitation,
  listCompanies,
  renameCompany,
} from "../controllers/oemCompany.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { emailAddress, oneOf, requiredString, validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const oemCompanyRouter = Router();

/* Every OEM-company operation is Platform Admin only. */
oemCompanyRouter.use(authenticate, requireRole("admin"));

const nameRule = { name: requiredString("Company name", { min: 2, max: 150 }) };
const inviteRule = {
  email: emailAddress("Invited email"),
  role: oneOf("Role", ["oem_admin", "oem_service_manager", "oem_service_executive"]),
};

oemCompanyRouter.post("/", validate(nameRule), asyncHandler(createCompany));
oemCompanyRouter.get("/", asyncHandler(listCompanies));
oemCompanyRouter.post(
  "/:companyId/invitations",
  validate(inviteRule),
  asyncHandler(createInvitation),
);
oemCompanyRouter.patch(
  "/:companyId/name",
  validate(nameRule),
  asyncHandler(renameCompany),
);
