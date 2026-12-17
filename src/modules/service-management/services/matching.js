import { EngineerProfile } from "../models/engineerProfile.model.js";
import { ServiceRequest } from "../models/serviceRequest.model.js";
import { findAvailableEngineers, haversineKm } from "./nearestEngineers.js";
import { ACTIVE_JOB_STATUSES } from "./statusMachine.js";

/**
 * Engineer recommendation engine.
 *
 * Complements the distance-only `/nearest-engineers` route with a ranked
 * shortlist that considers the dimensions the product plan calls out:
 *   - technical skill / brand expertise
 *   - availability & a fresh GPS reading
 *   - current workload vs. declared capacity
 *   - distance vs. declared service radius
 *
 * All weights are pure functions (see `scoreEngineer`) so they can be unit
 * tested without a database.
 */
export const MATCH_WEIGHTS = Object.freeze({
  skill: 40,
  proximity: 25,
  availability: 15,
  workload: 20,
});

const DEFAULT_RADIUS_KM = 50;
const DEFAULT_CAPACITY = 3;

/** Verification states that never appear in matching results. */
const NON_MATCHABLE_VERIFICATION = ["pending", "more_info_required", "rejected", "suspended"];

/** Normalise a free-text skill/brand into a comparable token. */
function token(value) {
  return String(value ?? "").trim().toLowerCase();
}

/** Expertise tokens declared by an engineer profile. */
export function profileExpertise(profile) {
  if (!profile) return [];
  const tokens = [
    ...(profile.brandsServiced ?? []),
    ...(profile.skills ?? []),
    ...(profile.productExpertise ?? []),
  ]
    .map(token)
    .filter(Boolean);
  return [...new Set(tokens)];
}

/**
 * Tokens we can infer from a service request. The request schema carries the
 * inverter brand/model but no explicit skill list, so brand is the honest,
 * data-driven signal available server-side. Callers may add more via
 * `options.requiredSkills` without changing persisted data.
 */
export function requestExpertise(request, requiredSkills = []) {
  return [...[request?.inverterBrand, ...requiredSkills].map(token).filter(Boolean)];
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

/**
 * Score one engineer against one request.
 *
 * Returns the numeric score plus the individual components so the UI (and an
 * auditor) can explain *why* an engineer was recommended.
 */
export function scoreEngineer({ engineer, profile, request, activeJobs = 0, requiredSkills = [] }) {
  const radiusKm = positiveNumber(profile?.serviceRadiusKm, DEFAULT_RADIUS_KM);
  const capacity = Math.round(positiveNumber(profile?.maxConcurrentJobs, DEFAULT_CAPACITY));

  /* Distance needs both the site and the engineer to have GPS. When either is
     missing we never invent a distance — the service zone (city) is used and
     the result says the precise distance is unavailable. */
  const hasCoordinates =
    request.latitude != null &&
    request.longitude != null &&
    engineer.latitude != null &&
    engineer.longitude != null;
  const distanceKm = hasCoordinates
    ? Number(
        haversineKm(
          request.latitude,
          request.longitude,
          engineer.latitude,
          engineer.longitude,
        ).toFixed(2),
      )
    : null;
  const cityMatch = Boolean(
    request.city &&
      profile?.city &&
      String(request.city).trim().toLowerCase() === String(profile.city).trim().toLowerCase(),
  );

  const wanted = requestExpertise(request, requiredSkills);
  const expertise = new Set(profileExpertise(profile));
  const matchedSkills = wanted.filter((item) => expertise.has(item));

  // No profile yet -> neutral skill score (legacy engineers stay usable);
  // a complete profile with no matching expertise scores lower.
  let skillScore = 10;
  let skillMatch = "unknown";
  if (profile) {
    if (matchedSkills.length > 0) {
      skillScore = MATCH_WEIGHTS.skill;
      skillMatch = "matched";
    } else if (wanted.length > 0) {
      skillScore = 5;
      skillMatch = "no_match";
    }
  }

  const withinRadius = distanceKm != null ? distanceKm <= radiusKm : false;
  const proximityScore =
    distanceKm != null
      ? withinRadius
        ? Math.round(MATCH_WEIGHTS.proximity * Math.max(0, 1 - distanceKm / radiusKm))
        : 0
      : cityMatch
        ? MATCH_WEIGHTS.proximity
        : 0;

  const availabilityScore = engineer.availability === "available" ? MATCH_WEIGHTS.availability : 0;

  const workloadScore =
    activeJobs < capacity ? Math.round(MATCH_WEIGHTS.workload * (1 - activeJobs / capacity)) : 0;
  const atCapacity = activeJobs >= capacity;

  const score = skillScore + proximityScore + availabilityScore + workloadScore;

  const reasons = [];
  if (skillMatch === "matched") reasons.push(`Expert in ${matchedSkills.join(", ")}`);
  else if (skillMatch === "no_match") reasons.push("No declared expertise for this brand");
  else reasons.push("Expertise not on file");
  if (distanceKm != null) {
    reasons.push(`${distanceKm} km from site (${withinRadius ? "within" : "outside"} ${radiusKm} km radius)`);
  } else {
    reasons.push(
      cityMatch
        ? `Service zone matches ${request.city} (precise distance unavailable without GPS)`
        : "Precise distance unavailable (no GPS coordinates)",
    );
  }
  reasons.push(availabilityScore ? "Available now" : `Currently ${engineer.availability}`);
  reasons.push(`${activeJobs}/${capacity} active jobs`);

  return {
    engineerUserId: engineer.engineerUserId,
    score,
    skillMatch,
    matchedSkills,
    distanceKm,
    distanceAvailable: distanceKm != null,
    cityMatch,
    radiusKm,
    withinRadius,
    availability: engineer.availability,
    locationUpdatedAt: engineer.locationUpdatedAt ?? null,
    activeJobs,
    maxConcurrentJobs: capacity,
    atCapacity,
    verificationStatus: profile?.verificationStatus ?? "unverified",
    reasons,
  };
}

/** Number of active jobs per engineer, read from the single source of truth. */
export async function activeJobCounts() {
  const rows = await ServiceRequest.aggregate([
    { $match: { status: { $in: ACTIVE_JOB_STATUSES }, assignedEngineerId: { $ne: null } } },
    { $group: { _id: "$assignedEngineerId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/**
 * Rank available engineers for a service request.
 *
 * Engineers without a recent location are excluded by `findAvailableEngineers`.
 * When `verifiedOnly` is true, engineers whose profile exists but is not
 * verified are also excluded (legacy engineers with no profile are kept so the
 * pre-verification demo flow keeps working).
 */
export async function recommendedEngineers(request, options = {}) {
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 5));
  const verifiedOnly = Boolean(options.verifiedOnly);
  const requiredSkills = Array.isArray(options.requiredSkills) ? options.requiredSkills : [];

  const hasCoordinates = request.latitude != null && request.longitude != null;
  const available = await findAvailableEngineers();
  const availableById = new Map(available.map((engineer) => [engineer.engineerUserId, engineer]));

  /* With GPS: rank engineers that have a live location. Without: fall back to
     the saved service zone (city) and clearly report unknown distance. */
  const profileFilter = hasCoordinates
    ? { engineerUserId: { $in: available.map((engineer) => engineer.engineerUserId) } }
    : request.city
      ? { city: new RegExp(`^${escapeRegExp(String(request.city).trim())}$`, "i") }
      : {};

  const [profiles, counts] = await Promise.all([
    EngineerProfile.find(profileFilter).lean(),
    activeJobCounts(),
  ]);
  const profileById = new Map(profiles.map((profile) => [profile.engineerUserId, profile]));

  const candidates = hasCoordinates
    ? available.map((engineer) => ({ engineer, profile: profileById.get(engineer.engineerUserId) }))
    : profiles.map((profile) => ({
        profile,
        engineer:
          availableById.get(profile.engineerUserId) ?? {
            engineerUserId: profile.engineerUserId,
            availability: "offline",
            latitude: null,
            longitude: null,
            locationUpdatedAt: null,
          },
      }));

  return candidates
    .map(({ engineer, profile }) => {
      if (verifiedOnly && profile && profile.verificationStatus !== "verified") return null;
      if (profile && NON_MATCHABLE_VERIFICATION.includes(profile.verificationStatus)) return null;
      return scoreEngineer({
        engineer,
        profile,
        request,
        activeJobs: counts.get(engineer.engineerUserId) ?? 0,
        requiredSkills,
      });
    })
    .filter(Boolean)
    .filter((candidate) => !candidate.atCapacity || options.includeAtCapacity === true)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER),
    )
    .slice(0, limit);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
