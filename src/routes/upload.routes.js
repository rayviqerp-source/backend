import { Router } from "express";
import { uploadCompanyLogo, uploadPhoto } from "../controllers/upload.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const uploadRouter = Router();

uploadRouter.post(
  "/photo",
  authenticate,
  requireRole("customer", "vendor", "admin"),
  asyncHandler(uploadPhoto),
);

uploadRouter.post(
  "/logo",
  authenticate,
  requireRole("vendor", "admin"),
  asyncHandler(uploadCompanyLogo),
);
