import mongoose from "mongoose";

/**
 * OEM organisation identity (Phase 1).
 *
 * `companyId` is generated server-side with a secure random value and is
 * immutable — it is never derived from the company name, so renaming a
 * company cannot change its identity.
 *
 * `verificationStatus` is the Super Admin onboarding decision. Records that
 * predate the field are treated as approved (they were live before the
 * workflow existed); new companies start `pending` until reviewed.
 */
export const OEM_VERIFICATION_STATUSES = ["pending", "approved", "rejected", "suspended"];

const documentSchema = new mongoose.Schema(
  {
    type: { type: String, trim: true, default: "other" },
    name: { type: String, required: true, trim: true },
    /** Hosted URL or reference path — binaries never live in this collection. */
    url: { type: String, required: true, trim: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const oemCompanySchema = new mongoose.Schema(
  {
    companyId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      immutable: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["active", "suspended"],
      default: "active",
      trim: true,
    },

    /* Partner contact & business details (all optional, filled over time). */
    contactPerson: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    gstNumber: { type: String, trim: true, default: "" },
    businessDetails: { type: String, trim: true, default: "" },
    documents: { type: [documentSchema], default: [] },

    /* Super Admin onboarding review. */
    verificationStatus: {
      type: String,
      enum: OEM_VERIFICATION_STATUSES,
      default: "pending",
      index: true,
    },
    verificationRemarks: { type: String, trim: true, default: "" },
    verifiedAt: { type: Date },
    verifiedBy: { type: String, trim: true, default: "" },

    /** Authenticated admin subject that created the record. */
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "oem_companies" },
);

oemCompanySchema.index({ verificationStatus: 1, createdAt: -1 });

export const OemCompany = mongoose.model("OemCompany", oemCompanySchema);
