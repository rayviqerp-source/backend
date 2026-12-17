import { Router } from "express";
import {
  getMyProfile,
  getProfile,
  listProfiles,
  reviewProfile,
  saveMyProfile,
} from "../controllers/engineerProfile.controller.js";
import { authenticate, requireRole } from "../../../middleware/auth.js";
import {
  numberInRange,
  oneOf,
  optionalString,
  requiredString,
  validate,
} from "../../../middleware/validate.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

export const engineerProfileRouter = Router();

engineerProfileRouter.use(authenticate);

/** Engineers own their onboarding payload; client input never sets identity. */
const onboardingRules = {
  fullName: optionalString("Full name", { max: 120 }),
  phone: requiredString("Phone", { min: 7, max: 30 }),
  email: optionalString("Email", { max: 160 }),
  photoUrl: optionalString("Photo URL", { max: 2000 }),
  experienceYears: numberInRange("Experience", { min: 0, max: 60 }),
  city: requiredString("City", { min: 2, max: 80 }),
  state: requiredString("State", { min: 2, max: 80 }),
  pincode: optionalString("Pincode", { max: 12 }),
  serviceRadiusKm: numberInRange("Service radius", { min: 1, max: 2000 }),
  maxConcurrentJobs: numberInRange("Maximum concurrent jobs", { min: 1, max: 20 }),
  verificationStatus: (value) =>
    value === undefined ? null : "verificationStatus is set by the Super Admin review.",
  reviewedAt: (value) => (value === undefined ? null : "reviewedAt is server-managed."),
  reviewedBy: (value) => (value === undefined ? null : "reviewedBy is server-managed."),
};

engineerProfileRouter.post(
  "/me",
  requireRole("engineer"),
  validate(onboardingRules),
  asyncHandler(saveMyProfile),
);
engineerProfileRouter.get("/me", requireRole("engineer"), asyncHandler(getMyProfile));

/** Super Admin verification queue and decision. */
engineerProfileRouter.get(
  "/",
  requireRole("admin"),
  validate({
    verificationStatus: oneOf("Verification status", [
      "unverified",
      "pending",
      "more_info_required",
      "verified",
      "rejected",
      "suspended",
    ]),
  }),
  asyncHandler(listProfiles),
);
engineerProfileRouter.get("/:engineerUserId", asyncHandler(getProfile));
engineerProfileRouter.post(
  "/:engineerUserId/review",
  requireRole("admin"),
  validate({
    decision: oneOf("Decision", ["approved", "rejected", "more_info", "suspended", "reinstated"]),
    remarks: optionalString("Remarks", { max: 1000 }),
  }),
  asyncHandler(reviewProfile),
);
