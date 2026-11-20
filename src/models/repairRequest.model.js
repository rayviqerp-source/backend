import mongoose from "mongoose";

export const REPAIR_STATUSES = ["pending", "accepted", "rejected", "in_progress", "completed"];

/**
 * Repair request status machine.
 *
 * Mirrors `REPAIR_REQUEST_TRANSITIONS` in the frontend (`lib/constants.ts`)
 * so the demo store and the API agree on what is a legal move.
 */
export const REPAIR_REQUEST_TRANSITIONS = {
  pending: ["accepted", "rejected"],
  accepted: ["in_progress", "rejected"],
  in_progress: ["completed"],
  rejected: [],
  completed: [],
};

const timelineEventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    actor: { type: String, required: true },
    actorRole: { type: String, required: true },
    type: {
      type: String,
      enum: ["created", "status", "note", "closure"],
      required: true,
    },
    title: { type: String, required: true },
    detail: { type: String, default: "" },
    fromStatus: { type: String, enum: REPAIR_STATUSES },
    toStatus: { type: String, enum: REPAIR_STATUSES },
  },
  { _id: false },
);

const contactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    company: { type: String, default: "", trim: true },
    email: { type: String, trim: true, lowercase: true },
    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, default: "", trim: true },
    pincode: { type: String, default: "", trim: true },
  },
  { _id: false },
);

const inverterSchema = new mongoose.Schema(
  {
    /** Equipment family — the field is named `inverter` for data compatibility. */
    productType: {
      type: String,
      enum: ["inverter", "battery", "other"],
      default: "inverter",
    },
    brand: { type: String, required: true, trim: true },
    model: { type: String, trim: true },
    capacityKw: { type: Number, min: 0, max: 1000 },
    category: { type: String, trim: true },
    serialNumber: { type: String, trim: true },
    yearOfInstallation: { type: String, trim: true },
  },
  { _id: false },
);

const problemSchema = new mongoose.Schema(
  {
    category: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true, minlength: 10 },
    errorCode: { type: String, trim: true },
  },
  { _id: false },
);

const attachmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ["image", "document"], default: "image" },
    sizeKb: { type: Number, default: 0, min: 0 },
    url: { type: String, default: "" },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

/**
 * Inverter repair service request.
 *
 * A customer raises the request against one repair company; the company
 * accepts or declines it and drives it through to completion. Every state
 * change appends a timeline event (customer-facing history) and an audit
 * entry (platform trail).
 */
const repairRequestSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true, unique: true, index: true },
    ref: { type: String, required: true, unique: true, index: true },
    customerId: { type: String, required: true, index: true },
    companyId: { type: String, required: true, index: true },
    status: { type: String, enum: REPAIR_STATUSES, default: "pending", index: true },
    contact: { type: contactSchema, required: true },
    inverter: { type: inverterSchema, required: true },
    problem: { type: problemSchema, required: true },
    serviceMode: {
      type: String,
      enum: ["on_site", "workshop", "remote", undefined],
      default: "on_site",
    },
    preferredDate: { type: Date },
    attachment: { type: attachmentSchema },
    companyNote: { type: String, default: "" },
    rejectionReason: { type: String, default: "" },
    completedAt: { type: Date },
    timeline: { type: [timelineEventSchema], default: [] },
    auditTrail: { type: [timelineEventSchema], default: [] },
  },
  { timestamps: true, collection: "repair_requests" },
);

/* Query helpers for the scopes the API enforces. */
repairRequestSchema.index({ customerId: 1, createdAt: -1 });
repairRequestSchema.index({ companyId: 1, status: 1, createdAt: -1 });
repairRequestSchema.index({ status: 1, createdAt: -1 });

export const RepairRequest = mongoose.model("RepairRequest", repairRequestSchema);
