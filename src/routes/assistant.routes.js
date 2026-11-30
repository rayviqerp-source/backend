import { Router } from "express";
import { ask, message } from "../controllers/assistant.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requiredString, validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const assistantRouter = Router();

const chatValidation = validate({
  message: requiredString("Message", { min: 1, max: 2000 }),
  history: (value) => {
    if (value === undefined) return null;
    if (!Array.isArray(value) || value.length > 20) {
      return "History must be an array of at most 20 messages.";
    }
    for (const item of value) {
      if (
        !item ||
        !["user", "assistant"].includes(item.role) ||
        typeof item.text !== "string" ||
        item.text.length > 4000
      ) {
        return "Invalid message in conversation history.";
      }
    }
    return null;
  },
});

/** Legacy public endpoint (standalone assistant page, no private data). */
assistantRouter.post("/message", chatValidation, asyncHandler(message));

/** Authenticated copilot — role and data context come from the JWT. */
assistantRouter.post("/ask", authenticate, chatValidation, asyncHandler(ask));
