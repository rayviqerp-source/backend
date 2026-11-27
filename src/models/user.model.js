import mongoose from "mongoose";

/**
 * Workspace account created through /register.
 *
 * Passwords are stored as `scrypt$<salt>$<hash>` (Node's built-in crypto), so
 * no plaintext credential ever reaches MongoDB or the browser.
 */
const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      lowercase: true,
    },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    role: {
      type: String,
      required: true,
      enum: [
        "oem_admin",
        "oem_service_manager",
        "oem_service_executive",
        "partner_manager",
        "engineer",
        "super_admin",
        "ops_manager",
        "support_executive",
      ],
    },
    company: { type: String, trim: true, default: "" },
    /**
     * Canonical OEM company id assigned from a verified invitation only.
     * Never accepted from a client payload.
     */
    oemCompanyId: { type: String, index: true, sparse: true, trim: true },
    /** Membership state; only "active" grants an OEM company claim in JWTs. */
    membershipStatus: {
      type: String,
      enum: ["active", "pending", "suspended"],
      index: true,
      sparse: true,
    },
    phone: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    status: { type: String, enum: ["active", "pending"], default: "active" },
  },
  { timestamps: true, collection: "workspace_users" },
);

export const User = mongoose.model("User", userSchema);
