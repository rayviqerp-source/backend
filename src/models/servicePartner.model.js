import mongoose from "mongoose";

/**
 * Service partner — a company that provides inverter repair services.
 *
 * The same record backs the vendor panel (engineer rosters) and the repair
 * directory customers pick from, so the id space stays `SP-0x`.
 */
const servicePartnerSchema = new mongoose.Schema(
  {
    partnerId: { type: String, required: true, unique: true, index: true, trim: true },
    name: { type: String, required: true, trim: true },
    contactName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    since: { type: String, required: true },
    /* Repair directory attributes */
    repairSpecialities: { type: [String], default: [] },
    brandsServiced: { type: [String], default: [] },
    serviceModes: { type: [String], default: [] },
    avgTurnaround: { type: String, default: "" },
    jobsCompleted: { type: Number, default: 0, min: 0 },
    /* Bundled logo image served on the public repair vendor card */
    image: { type: String, default: "" },
    /* Hosted URL (or data URL in the local demo) of the company logo */
    logoUrl: { type: String, default: "" },
    /** Authenticated vendor account that self-registered this company. */
    ownerUserId: { type: String, index: true, sparse: true, trim: true },
  },
  { timestamps: true, collection: "service_partners" },
);

export const ServicePartner = mongoose.model("ServicePartner", servicePartnerSchema);
