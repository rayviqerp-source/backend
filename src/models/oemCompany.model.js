import mongoose from "mongoose";

/**
 * OEM organisation identity (Phase 1).
 *
 * `companyId` is generated server-side with a secure random value and is
 * immutable — it is never derived from the company name, so renaming a
 * company cannot change its identity.
 */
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
    /** Authenticated admin subject that created the record. */
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "oem_companies" },
);

export const OemCompany = mongoose.model("OemCompany", oemCompanySchema);
