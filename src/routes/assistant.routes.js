import { Router } from "express";
import { message } from "../controllers/assistant.controller.js";
import { requiredString, validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const assistantRouter = Router();

/** Text-only chat — no credentials are sent by the browser. */
assistantRouter.post(
  "/message",
  validate({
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
          item.text.length > 2000
        ) {
          return "Invalid message in conversation history.";
        }
      }
      return null;
    },
  }),
  asyncHandler(message),
);
