import { Router } from "express";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  updateConversation,
} from "../controllers/conversation.controller.js";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const conversationRouter = Router();

conversationRouter.use(authenticate);

/** All routes below are scoped to the JWT subject in the controller. */
conversationRouter.get("/", asyncHandler(listConversations));
conversationRouter.post("/", asyncHandler(createConversation));
conversationRouter.get("/:id", asyncHandler(getConversation));
conversationRouter.patch(
  "/:id",
  validate({ title: (v) => (v === undefined || String(v).length <= 120 ? null : "Title too long") }),
  asyncHandler(updateConversation),
);
conversationRouter.delete("/:id", asyncHandler(deleteConversation));
