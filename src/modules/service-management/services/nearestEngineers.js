import { env } from "../../../config/env.js";
import { EngineerPresence } from "../../../models/engineerPresence.model.js";

/** Great-circle distance in kilometres (Haversine formula). */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Oldest acceptable location reading; older readings are treated as stale. */
export function staleBefore() {
  const minutes = Number.isFinite(env.locationStaleMinutes) && env.locationStaleMinutes > 0
    ? env.locationStaleMinutes
    : 15;
  return new Date(Date.now() - minutes * 60 * 1000);
}

/**
 * Available engineers with a real, recent GPS reading.
 * Missing coordinates, non-available engineers and stale readings are excluded.
 */
export async function findAvailableEngineers() {
  return EngineerPresence.find({
    availability: "available",
    latitude: { $ne: null, $exists: true },
    longitude: { $ne: null, $exists: true },
    locationUpdatedAt: { $gte: staleBefore() },
  }).lean();
}

/** Three nearest engineers to a point, sorted by distance ascending. */
export async function nearestEngineers(latitude, longitude) {
  const engineers = await findAvailableEngineers();
  return engineers
    .map((e) => ({
      engineerUserId: e.engineerUserId,
      distanceKm: Number(haversineKm(latitude, longitude, e.latitude, e.longitude).toFixed(2)),
      availability: e.availability,
      locationUpdatedAt: e.locationUpdatedAt,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 3);
}
