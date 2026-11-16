import mongoose from "mongoose";

/** Customer account that can raise inverter repair requests. */
const customerSchema = new mongoose.Schema(
  {
    customerId: { type: String, required: true, unique: true, index: true, trim: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    company: { type: String, trim: true },
    type: {
      type: String,
      enum: ["end_customer", "dealer", "epc"],
      default: "end_customer",
    },
    city: { type: String, required: true, trim: true },
    state: { type: String, default: "", trim: true },
    pincode: { type: String, default: "", trim: true },
  },
  { timestamps: true, collection: "customers" },
);

export const Customer = mongoose.model("Customer", customerSchema);
