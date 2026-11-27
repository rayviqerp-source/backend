import mongoose from "mongoose";

/**
 * Latest known presence of an engineer.
 *
 * The key is the authenticated engineer's User ID from the JWT — never a
 * client-supplied value. Location fields are only written when a fresh GPS
 * reading is submitted, so a stale reading is never reused as a new one.
 * Availability is independent: receiving a location never makes an engineer
 * "available" automatically.
 */
const engineerPresenceSchema = new mongoose.Schema(
  {
    engineerUserId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    latitude: {
      type: Number,
      min: -90,
      max: 90,
    },
    longitude: {
      type: Number,
      min: -180,
      max: 180,
    },
    locationUpdatedAt: { type: Date },
    availability: {
      type: String,
      enum: ["available", "busy", "offline"],
      default: "offline",
    },
  },
  { timestamps: true, collection: "engineer_presence" },
);

export const EngineerPresence = mongoose.model("EngineerPresence", engineerPresenceSchema);
