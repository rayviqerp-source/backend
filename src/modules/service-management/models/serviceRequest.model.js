import mongoose from "mongoose";

/**
 * OEM service requests.
 *
 * This is a NEW collection used only by the isolated service-management
 * module. It never touches the existing repair_requests collection.
 *
 * The schema is intentionally extensible: engineer assignment, GPS tracking,
 * repair reports and billing can add fields later without a redesign.
 */
const timelineEventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now, required: true },
    fromStatus: { type: String, default: null },
    status: { type: String, required: true },
    remarks: { type: String, default: "", trim: true },
    actor: { type: String, required: true },
    /** Authenticated User ID of whoever made the change (added in Phase 6). */
    actorUserId: { type: String },
    actorRole: { type: String, required: true },
  },
  { _id: false },
);

const serviceRequestSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    /** Tenant identity taken from the authenticated JWT — never from the body. */
    oemCompanyId: { type: String, required: true, index: true, trim: true },

    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, required: true, trim: true },
    customerEmail: { type: String, trim: true, lowercase: true, default: "" },

    inverterBrand: { type: String, required: true, trim: true },
    inverterModel: { type: String, required: true, trim: true },

    address: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },

    /** Numeric GPS coordinates; both or neither, validated together. */
    latitude: {
      type: Number,
      validate: {
        validator: function (value) {
          if (value == null) return true;
          return this.longitude != null && value >= -90 && value <= 90;
        },
        message: "Latitude requires longitude and must be between -90 and 90.",
      },
    },
    longitude: {
      type: Number,
      validate: {
        validator: function (value) {
          if (value == null) return true;
          return this.latitude != null && value >= -180 && value <= 180;
        },
        message: "Longitude requires latitude and must be between -180 and 180.",
      },
    },

    issueDescription: { type: String, required: true, trim: true, minlength: 10, maxlength: 3000 },
    attachments: { type: [String], default: [] },

    /** Equipment family being serviced (inverter is the historic default). */
    equipmentType: {
      type: String,
      enum: ["inverter", "battery", "solar_system", "other"],
      default: "inverter",
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
      index: true,
    },
    /** Technical skills the OEM expects; fed into engineer matching. */
    requiredSkills: { type: [String], default: [] },
    preferredServiceDate: { type: Date },

    status: {
      type: String,
      required: true,
      enum: [
        "submitted",
        "under_review",
        "assigned",
        "accepted",
        "on_the_way",
        "reached_location",
        "work_in_progress",
        "in_progress",
        "report_submitted",
        "completed",
        "unable_to_complete",
        "rejected",
        "cancelled",
      ],
      default: "submitted",
      index: true,
    },
    timeline: { type: [timelineEventSchema], default: [] },

    /* Manual assignment (Admin only). Written by the server, never by clients. */
    assignedEngineerId: { type: String, index: true },
    assignedBy: { type: String },
    assignedAt: { type: Date },
    assignmentHistory: {
      type: [
        {
          _id: false,
          engineerUserId: String,
          previousEngineerUserId: String,
          assignedBy: String,
          assignedAt: { type: Date, default: Date.now },
          action: String,
        },
      ],
      default: [],
    },

    /** Repair report written by the assigned engineer (Phase 7). */
    report: {
      type: {
        _id: false,
        engineerUserId: String,
        diagnosis: String,
        workPerformed: String,
        partsReplaced: String,
        finalRemarks: String,
        completionDetails: String,
        photos: [
          {
            _id: false,
            name: String,
            url: String,
          },
        ],
        submittedAt: Date,
        updatedAt: Date,
        /* RAYVIQ Super Admin review before the OEM receives the report. */
        reviewStatus: {
          type: String,
          enum: ["submitted", "forwarded", "needs_rework", "approved"],
          default: "submitted",
        },
        reviewedBy: String,
        reviewedAt: Date,
        reviewRemarks: String,
        forwardedAt: Date,
      },
      default: null,
    },

    /** Authenticated user id from the JWT — never accepted from the client. */
    createdBy: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "service_requests" },
);

serviceRequestSchema.index({ oemCompanyId: 1, status: 1 });
serviceRequestSchema.index({ status: 1, createdAt: -1 });

export const ServiceRequest = mongoose.model("ServiceRequest", serviceRequestSchema);
