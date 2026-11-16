import { Router } from "express";
import { login, refresh } from "../controllers/auth.controller.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const authRouter = Router();

authRouter.post("/login", asyncHandler(login));
authRouter.post("/refresh", asyncHandler(refresh));
