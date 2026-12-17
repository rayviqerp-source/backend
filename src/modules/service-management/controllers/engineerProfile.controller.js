import { EngineerProfile } from "../models/engineerProfile.model.js";
import { User } from "../../../models/user.model.js";
import { findDemoIdentity } from "../../../data/demoIdentities.js";
import {
  conflictProblem,
  forbiddenProblem,
  notFoundProblem,
  unprocessableProblem,
} from "../../../utils/problem.js";

const MAX_DOCUMENTS = 10;
const DOCUMENT_URL = /^(https?:\/\/|\/|data:image\/)/i;

function toView(doc) {
  return {
    engineerUserId: doc.engineerUserId,
    fullName: doc.fullName,
    phone: doc.phone,
    email: doc.email || undefined,
    photoUrl: doc.photoUrl || undefined,
    experienceYears: doc.experienceYears ?? 0,
    city: doc.city,
    state: doc.state,
    pincode: doc.pincode || undefined,
    skills: doc.skills ?? [],
    brandsServiced: doc.brandsServiced ?? [],
    productExpertise: doc.productExpertise ?? [],
    serviceRadiusKm: doc.serviceRadiusKm,
    maxConcurrentJobs: doc.maxConcurrentJobs,
    documents: doc.documents ?? [],
    verificationStatus: doc.verificationStatus,
    submittedAt: doc.submittedAt ?? null,
    reviewedAt: doc.reviewedAt ?? null,
    reviewedBy: doc.reviewedBy || undefined,
    reviewRemarks: doc.reviewRemarks || undefined,
    rating: doc.rating ?? 0,
    completedJobs: doc.completedJobs ?? 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function displayName(engineerUserId, fallback = "") {
  if (/^[0-9a-fA-F]{24}$/.test(engineerUserId)) {
    const user = await User.findById(engineerUserId).select("name").lean();
    if (user?.name) return user.name;
  }
  return findDemoIdentity(engineerUserId)?.name ?? fallback;
}

function stringList(value, max = 40) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const cleaned = [...new Set(value.map((item) => String(item).trim()).filter(Boolean))];
  return cleaned.slice(0, max);
}

function normaliseDocuments(value, instance) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_DOCUMENTS) {
    throw unprocessableProblem(`Provide at most ${MAX_DOCUMENTS} verification documents.`, instance);
  }
  const now = new Date();
  return value.map((document) => {
    const type = String(document?.type ?? "other").trim();
    const name = String(document?.name ?? "").trim();
    const url = String(document?.url ?? "").trim();
    if (!name || !DOCUMENT_URL.test(url)) {
      throw unprocessableProblem(
        "Each document needs a name and a URL or reference path.",
        instance,
      );
    }
    return {
      type: ["identity_proof", "certification", "insurance", "other"].includes(type)
        ? type
        : "other",
      name,
      url,
      uploadedAt: now,
    };
  });
}

/**
 * POST /api/engineer-profiles/me — engineer submits / resubmits onboarding.
 * Identity is the JWT subject; verification is always reset to `pending` so a
 * resubmission cannot silently inherit a previous approval.
 */
export async function saveMyProfile(req, res) {
  const engineerUserId = req.auth.subject;
  const body = req.body ?? {};

  const skills = stringList(body.skills);
  const brandsServiced = stringList(body.brandsServiced);
  const productExpertise = stringList(body.productExpertise);
  if (!skills || !brandsServiced || !productExpertise) {
    throw unprocessableProblem(
      "skills, brandsServiced and productExpertise must be arrays.",
      req.originalUrl,
    );
  }

  const documents = normaliseDocuments(body.documents, req.originalUrl);
  const fullName =
    String(body.fullName ?? "").trim() || (await displayName(engineerUserId));
  if (!fullName) {
    throw unprocessableProblem("A full name is required on first submission.", req.originalUrl);
  }

  const radius = Number(body.serviceRadiusKm ?? 50);
  const capacity = Number(body.maxConcurrentJobs ?? 3);
  if (!Number.isFinite(radius) || radius < 1 || radius > 2000) {
    throw unprocessableProblem("serviceRadiusKm must be between 1 and 2000.", req.originalUrl);
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 20) {
    throw unprocessableProblem("maxConcurrentJobs must be a whole number between 1 and 20.", req.originalUrl);
  }

  const experienceYears = Number(body.experienceYears ?? 0);
  if (!Number.isFinite(experienceYears) || experienceYears < 0 || experienceYears > 60) {
    throw unprocessableProblem("experienceYears must be between 0 and 60.", req.originalUrl);
  }

  const now = new Date();
  const existing = await EngineerProfile.findOne({ engineerUserId }).lean();

  const profile = await EngineerProfile.findOneAndUpdate(
    { engineerUserId },
    {
      $set: {
        fullName,
        phone: String(body.phone ?? "").trim(),
        email: String(body.email ?? "").trim().toLowerCase(),
        photoUrl: String(body.photoUrl ?? "").trim(),
        experienceYears,
        city: String(body.city ?? "").trim(),
        state: String(body.state ?? "").trim(),
        pincode: String(body.pincode ?? "").trim(),
        skills,
        brandsServiced,
        productExpertise,
        serviceRadiusKm: radius,
        maxConcurrentJobs: capacity,
        documents,
        verificationStatus: "pending",
        submittedAt: now,
        reviewedAt: null,
        reviewedBy: "",
        reviewRemarks: "",
      },
      $setOnInsert: { engineerUserId },
    },
    { new: true, upsert: true, runValidators: true },
  );

  return res.status(existing ? 200 : 201).json(toView(profile));
}

/** GET /api/engineer-profiles/me — engineer reads their own onboarding state. */
export async function getMyProfile(req, res) {
  const profile = await EngineerProfile.findOne({ engineerUserId: req.auth.subject }).lean();
  if (!profile) {
    return res.json({
      engineerUserId: req.auth.subject,
      fullName: await displayName(req.auth.subject),
      verificationStatus: "unverified",
      submittedAt: null,
      documents: [],
    });
  }
  return res.json(toView(profile));
}

/** GET /api/engineer-profiles — Super Admin verification queue. */
export async function listProfiles(req, res) {
  const filter = {};
  if (req.query.verificationStatus) {
    filter.verificationStatus = String(req.query.verificationStatus).trim();
  }

  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limitRaw = Number.parseInt(String(req.query.limit ?? "50"), 10) || 50;
  const limit = Math.min(200, Math.max(1, limitRaw));

  const [docs, total] = await Promise.all([
    EngineerProfile.find(filter)
      .sort({ submittedAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    EngineerProfile.countDocuments(filter),
  ]);

  return res.json({
    count: docs.length,
    total,
    page,
    totalPages: Math.ceil(total / limit),
    profiles: docs.map(toView),
  });
}

/** GET /api/engineer-profiles/:engineerUserId — admin or the engineer themselves. */
export async function getProfile(req, res) {
  const engineerUserId = req.params.engineerUserId;
  if (req.auth.role !== "admin" && req.auth.subject !== engineerUserId) {
    throw forbiddenProblem("You may only read your own engineer profile.", req.originalUrl);
  }
  const profile = await EngineerProfile.findOne({ engineerUserId }).lean();
  if (!profile) throw notFoundProblem("Engineer profile not found.", req.originalUrl);
  return res.json(toView(profile));
}

/** Review decision -> resulting verification status. */
const REVIEW_DECISIONS = {
  approved: "verified",
  rejected: "rejected",
  more_info: "more_info_required",
  suspended: "suspended",
  reinstated: "verified",
};

/**
 * POST /api/engineer-profiles/:engineerUserId/review — Super Admin decision.
 *
 * `decision`: approved | rejected | more_info | suspended | reinstated.
 * Rejection, more-info and suspension require remarks. Suspension applies to
 * already-approved engineers; reinstatement restores them. Uses optimistic
 * concurrency so two reviewers cannot both approve a profile.
 */
export async function reviewProfile(req, res) {
  const decision = String(req.body?.decision ?? "").trim().toLowerCase();
  const remarks = String(req.body?.remarks ?? req.body?.reviewRemarks ?? "").trim();
  if (!Object.hasOwn(REVIEW_DECISIONS, decision)) {
    throw unprocessableProblem(
      `decision must be one of: ${Object.keys(REVIEW_DECISIONS).join(", ")}.`,
      req.originalUrl,
    );
  }
  if (["rejected", "more_info", "suspended"].includes(decision) && !remarks) {
    throw unprocessableProblem("A reason is required for this decision.", req.originalUrl);
  }

  const existing = await EngineerProfile.findOne({ engineerUserId: req.params.engineerUserId });
  if (!existing) throw notFoundProblem("Engineer profile not found.", req.originalUrl);
  if (existing.verificationStatus === "unverified") {
    throw unprocessableProblem("The engineer has not submitted an onboarding profile.", req.originalUrl);
  }
  if (decision === "suspended" && existing.verificationStatus !== "verified") {
    throw unprocessableProblem("Only an approved engineer can be suspended.", req.originalUrl);
  }
  if (decision === "reinstated" && existing.verificationStatus !== "suspended") {
    throw unprocessableProblem("Only a suspended engineer can be reinstated.", req.originalUrl);
  }

  const updated = await EngineerProfile.findOneAndUpdate(
    { engineerUserId: existing.engineerUserId, __v: existing.__v },
    {
      $set: {
        verificationStatus: REVIEW_DECISIONS[decision],
        reviewedAt: new Date(),
        reviewedBy: req.auth.subject || req.auth.name,
        reviewRemarks: remarks,
      },
      $inc: { __v: 1 },
    },
    { new: true },
  );
  if (!updated) {
    throw conflictProblem("This profile was reviewed by another admin; reload and retry.", req.originalUrl);
  }
  return res.json(toView(updated));
}
