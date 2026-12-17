import { Router } from "express";
import {
  createCompany,
  createInvitation,
  getCompany,
  listCompanies,
  renameCompany,
  setCompanyVerification,
  updateCompany,
} from "../controllers/oemCompany.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  emailAddress,
  oneOf,
  optionalString,
  requiredString,
  validate,
} from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const oemCompanyRouter = Router();

/* Every OEM-company operation is Platform Admin only. */
oemCompanyRouter.use(authenticate, requireRole("admin"));

const nameRule = { name: requiredString("Company name", { min: 2, max: 150 }) };
const inviteRule = {
  email: emailAddress("Invited email"),
  role: oneOf("Role", ["oem_admin", "oem_service_manager", "oem_service_executive"]),
};
const detailsRule = {
  contactPerson: optionalString("Contact person", { max: 120 }),
  email: emailAddress("Email"),
  phone: optionalString("Phone", { max: 30 }),
  city: optionalString("City", { max: 80 }),
  state: optionalString("State", { max: 80 }),
  gstNumber: optionalString("GST number", { max: 30 }),
  businessDetails: optionalString("Business details", { max: 2000 }),
};

oemCompanyRouter.post("/", validate(nameRule), asyncHandler(createCompany));
oemCompanyRouter.get("/", asyncHandler(listCompanies));
oemCompanyRouter.get("/:companyId", asyncHandler(getCompany));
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
oemCompanyRouter.patch("/:companyId", validate(detailsRule), asyncHandler(updateCompany));
oemCompanyRouter.patch(
  "/:companyId/verification",
  validate({
    decision: oneOf("Decision", ["approved", "rejected", "suspended"]),
    remarks: optionalString("Remarks", { max: 1000 }),
  }),
  asyncHandler(setCompanyVerification),
);
