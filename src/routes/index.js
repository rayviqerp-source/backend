import { Router } from "express";
import { authRouter } from "./auth.routes.js";
import { repairCompanyRouter } from "./repairCompany.routes.js";
import { repairRequestRouter } from "./repairRequest.routes.js";
import { uploadRouter } from "./upload.routes.js";

export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/repair-companies", repairCompanyRouter);
apiRouter.use("/repair-requests", repairRequestRouter);
apiRouter.use("/uploads", uploadRouter);
