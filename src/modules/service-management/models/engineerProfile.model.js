import mongoose from "mongoose";

/**
 * Engineer onboarding & verification profile.
 *
 * This is a NEW collection. It deliberately does NOT duplicate the two existing
 * engineer records:
 *   - `workspace_users` (User) holds the authentication account and its role.
 *   - `engineer_presence` holds live GPS coordinates and availability.
 *
 * `engineer_profiles` holds the stable, KYC-style data an engineer submits once
 * (skills, service radius, capacity and identity documents) plus the
 * Super Admin verification decision. Matching reads this collection to rank
 * engineers by skill and workload; assignment reads `verificationStatus` so an
 * unverified engineer cannot be sent on a job.
 */
export const VERIFICATION_STATUSES = [
  "unverified",
  "pending",
  "more_info_required",
  "verified",
  "rejected",
  "suspended",
];

/** Statuses that may receive an assignment or appear in matching results. */
export const ASSIGNABLE_VERIFICATION_STATUSES = ["verified"];

const DOCUMENT_TYPES = ["identity_proof", "certification", "insurance", "other"];

const documentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: DOCUMENT_TYPES, default: "other" },
    name: { type: String, required: true, trim: true },
    /** Hosted URL or reference path — binaries never live in this collection. */
    url: { type: String, required: true, trim: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const engineerProfileSchema = new mongoose.Schema(
  {
    /** JWT subject — a real User id or a demo persona id such as USR-04. */
    engineerUserId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: "" },
    /** Optional profile photo URL; the UI falls back to initials. */
    photoUrl: { type: String, trim: true, default: "" },
    experienceYears: { type: Number, default: 0, min: 0, max: 60 },

    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, trim: true, default: "" },

    /** Technical skills / product expertise used by the matching engine. */
    skills: { type: [String], default: [] },
    brandsServiced: { type: [String], default: [] },
    productExpertise: { type: [String], default: [] },

    /** Geographic reach and concurrent-job capacity drive recommendation scores. */
    serviceRadiusKm: { type: Number, default: 50, min: 1, max: 2000 },
    maxConcurrentJobs: { type: Number, default: 3, min: 1, max: 20 },

    documents: { type: [documentSchema], default: [] },

    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "unverified",
      index: true,
    },
    submittedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewedBy: { type: String, default: "" },
    reviewRemarks: { type: String, default: "", trim: true },

    /** Denormalised performance hints; never trusted for authorization. */
    rating: { type: Number, default: 0, min: 0, max: 5 },
    completedJobs: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, collection: "engineer_profiles" },
);

engineerProfileSchema.index({ verificationStatus: 1, submittedAt: -1 });

export const EngineerProfile = mongoose.model("EngineerProfile", engineerProfileSchema);
