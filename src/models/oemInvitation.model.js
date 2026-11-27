import mongoose from "mongoose";

/**
 * Single-use OEM invitation. Only the token hash is stored; the raw token is
 * returned once to the Admin who creates it and is never persisted.
 */
const oemInvitationSchema = new mongoose.Schema(
  {
    companyId: { type: String, required: true, index: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    role: {
      type: String,
      required: true,
      enum: ["oem_admin", "oem_service_manager", "oem_service_executive"],
    },
    tokenHash: { type: String, required: true, unique: true, index: true, trim: true },
    expiresAt: { type: Date, required: true },
    used: { type: Boolean, default: false },
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "oem_invitations" },
);

export const OemInvitation = mongoose.model("OemInvitation", oemInvitationSchema);
