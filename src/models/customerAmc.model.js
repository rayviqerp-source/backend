import mongoose from "mongoose";

/** Customer AMC contract, scoped to one OEM company. */
const customerAmcSchema = new mongoose.Schema(
  {
    recordId: { type: String, required: true, unique: true, index: true, trim: true },
    oemCompanyId: { type: String, required: true, index: true, trim: true },
    /** Customer reference — a customer name (or an id from the customer app). */
    customerRef: { type: String, required: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    /** Free-form installation / site reference. */
    siteRef: { type: String, default: "", trim: true },
    planId: { type: String, required: true, index: true, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    price: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["active", "expired", "cancelled"],
      default: "active",
      index: true,
    },
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "customer_amcs" },
);

customerAmcSchema.index({ oemCompanyId: 1, status: 1 });

export const CustomerAmc = mongoose.model("CustomerAmc", customerAmcSchema);
