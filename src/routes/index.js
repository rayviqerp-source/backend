import { Router } from "express";
import { assistantRouter } from "./assistant.routes.js";
import { authRouter } from "./auth.routes.js";
import { conversationRouter } from "./conversation.routes.js";
import { billingRouter } from "./billing.routes.js";
import { engineerPresenceRouter } from "./engineerPresence.routes.js";
import { oemCompanyRouter } from "./oemCompany.routes.js";
import { repairCompanyRouter } from "./repairCompany.routes.js";
import { repairRequestRouter } from "./repairRequest.routes.js";
import { serviceRequestRouter } from "../modules/service-management/routes/serviceRequest.routes.js";
import { engineerProfileRouter } from "../modules/service-management/routes/engineerProfile.routes.js";
import { uploadRouter } from "./upload.routes.js";

export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
/* AMC, pricing and billing (Admin-managed catalogue, company-scoped records). */
apiRouter.use("/billing", billingRouter);
/* AI Copilot conversations — owner-scoped by the verified JWT. */
apiRouter.use("/conversations", conversationRouter);
/* Phase 3 — engineer GPS location and availability. */
apiRouter.use("/engineers", engineerPresenceRouter);
/* Phase 1 — OEM company identity (Platform Admin only). */
apiRouter.use("/oem-companies", oemCompanyRouter);
apiRouter.use("/repair-companies", repairCompanyRouter);
apiRouter.use("/repair-requests", repairRequestRouter);
/* New isolated OEM service-management module (additive). */
apiRouter.use("/service", serviceRequestRouter);
/* Engineer onboarding & Super Admin verification (additive). */
apiRouter.use("/engineer-profiles", engineerProfileRouter);
apiRouter.use("/uploads", uploadRouter);
apiRouter.use("/assistant", assistantRouter);
