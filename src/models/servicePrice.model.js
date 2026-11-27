import mongoose from "mongoose";

/** Global service-price catalogue (Admin-managed). */
const servicePriceSchema = new mongoose.Schema(
  {
    priceId: { type: String, required: true, unique: true, index: true, trim: true },
    serviceType: { type: String, required: true, trim: true, index: true },
    price: { type: Number, required: true, min: 0 },
    description: { type: String, default: "", trim: true },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  },
  { timestamps: true, collection: "service_prices" },
);

export const ServicePrice = mongoose.model("ServicePrice", servicePriceSchema);
