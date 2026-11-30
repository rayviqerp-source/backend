import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, required: true, enum: ["user", "assistant"] },
    text: { type: String, required: true },
    at: { type: Date, default: Date.now, required: true },
  },
  { _id: false },
);

/**
 * AI Copilot conversation. Owner is taken from the verified JWT on every
 * request — never from the client body — so users cannot read each other's
 * conversations.
 */
const conversationSchema = new mongoose.Schema(
  {
    conversationId: { type: String, required: true, unique: true, index: true, trim: true },
    ownerSubject: { type: String, required: true, index: true, trim: true },
    ownerRole: { type: String, default: "", trim: true },
    oemCompanyId: { type: String, default: "", index: true, trim: true },
    title: { type: String, default: "New conversation", trim: true, maxlength: 120 },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true, collection: "conversations" },
);

conversationSchema.index({ ownerSubject: 1, updatedAt: -1 });

export const Conversation = mongoose.model("Conversation", conversationSchema);
