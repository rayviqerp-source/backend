import { Router } from "express";
import {
  getMyPresence,
  listEngineerLocations,
  updateMyAvailability,
  updateMyLocation,
} from "../controllers/engineerPresence.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { isBlank, numberInRange, oneOf, validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const engineerPresenceRouter = Router();

/* GPS readings must be present — a missing value is never treated as "keep old". */
const requiredLatitude = (value) => {
  if (isBlank(value)) return "Latitude is required.";
  return numberInRange("Latitude", { min: -90, max: 90 })(value);
};
const requiredLongitude = (value) => {
  if (isBlank(value)) return "Longitude is required.";
  return numberInRange("Longitude", { min: -180, max: 180 })(value);
};

engineerPresenceRouter.use(authenticate);

/** Engineer reads their own presence (matches frontend GET /me/location). */
engineerPresenceRouter.get(
  "/me/location",
  requireRole("engineer"),
  asyncHandler(getMyPresence),
);

/** Engineers only ever update their own presence — id comes from the JWT. */
engineerPresenceRouter.patch(
  "/me/location",
  requireRole("engineer"),
  validate({
    latitude: requiredLatitude,
    longitude: requiredLongitude,
  }),
  asyncHandler(updateMyLocation),
);

engineerPresenceRouter.patch(
  "/me/availability",
  requireRole("engineer"),
  validate({ availability: oneOf("Availability", ["available", "busy", "offline"]) }),
  asyncHandler(updateMyAvailability),
);

/** Admin-only full presence list. */
engineerPresenceRouter.get(
  "/locations",
  requireRole("admin"),
  asyncHandler(listEngineerLocations),
);
