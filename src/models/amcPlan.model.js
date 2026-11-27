import mongoose from "mongoose";

/** Global AMC plan catalogue (Admin-managed, not company-specific). */
const amcPlanSchema = new mongoose.Schema(
  {
    planId: { type: String, required: true, unique: true, index: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    price: { type: Number, required: true, min: 0 },
    /** Duration in months. */
    durationMonths: { type: Number, required: true, min: 1, max: 120 },
    coverage: { type: String, default: "", trim: true },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  },
  { timestamps: true, collection: "amc_plans" },
);

export const AmcPlan = mongoose.model("AmcPlan", amcPlanSchema);
