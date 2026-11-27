import mongoose from "mongoose";

/** Invoice linked to a service request and/or a customer AMC record. */
const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true, index: true, trim: true },
    oemCompanyId: { type: String, required: true, index: true, trim: true },
    customerRef: { type: String, required: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    /** At least one of these references is expected. */
    serviceRequestId: { type: String, default: "", trim: true, index: true },
    amcRecordId: { type: String, default: "", trim: true, index: true },
    lineItemDescription: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "partially_paid", "cancelled"],
      default: "pending",
      index: true,
    },
    invoiceDate: { type: Date, required: true },
    dueDate: { type: Date, required: true },
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "invoices" },
);

invoiceSchema.index({ oemCompanyId: 1, paymentStatus: 1 });

export const Invoice = mongoose.model("Invoice", invoiceSchema);
