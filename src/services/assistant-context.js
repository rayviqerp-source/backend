import { ServiceRequest } from "../modules/service-management/models/serviceRequest.model.js";
import { EngineerPresence } from "../models/engineerPresence.model.js";
import { OemCompany } from "../models/oemCompany.model.js";
import { CustomerAmc } from "../models/customerAmc.model.js";
import { Invoice } from "../models/invoice.model.js";
import { ACTIVE_JOB_STATUSES } from "../modules/service-management/services/statusMachine.js";

/**
 * Read-only, identity-scoped facts for the AI copilot. Every query is driven
 * by req.auth (verified JWT), never by a client-supplied role or company id.
 * Gemini only receives these summaries — it never sees a model or a query.
 */
export async function buildAssistantContext(auth) {
  const role = auth?.role;
  if (!role) return { role: "guest", facts: "No verified session is available." };

  if (role === "admin") {
    const [requestsByStatus, totalEngineers, available, busy, offline, companies] =
      await Promise.all([
        ServiceRequest.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
        EngineerPresence.countDocuments({}),
        EngineerPresence.countDocuments({ availability: "available" }),
        EngineerPresence.countDocuments({ availability: "busy" }),
        EngineerPresence.countDocuments({ availability: "offline" }),
        OemCompany.countDocuments({}),
      ]);
    const statuses = Object.fromEntries(requestsByStatus.map((s) => [s._id, s.count]));
    return {
      role,
      facts: [
        `OEM companies registered: ${companies}.`,
        `Engineer presence records: ${totalEngineers} (available ${available}, busy ${busy}, offline ${offline}).`,
        `Service requests by status: ${JSON.stringify(statuses)}.`,
      ].join(" "),
    };
  }

  if (role === "oem") {
    const companyId = auth.oemCompanyId;
    if (!companyId) {
      return { role, facts: "Your account has no verified OEM company, so company data is unavailable." };
    }
    const [requestsByStatus, available, totalRequests, amc, invoices] = await Promise.all([
      ServiceRequest.aggregate([
        { $match: { oemCompanyId: companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      EngineerPresence.countDocuments({ availability: "available" }),
      ServiceRequest.countDocuments({ oemCompanyId: companyId }),
      CustomerAmc.countDocuments({ oemCompanyId: companyId }),
      Invoice.countDocuments({ oemCompanyId: companyId }),
    ]);
    const statuses = Object.fromEntries(requestsByStatus.map((s) => [s._id, s.count]));
    return {
      role,
      companyId,
      facts: [
        `Your company has ${totalRequests} service requests. By status: ${JSON.stringify(statuses)}.`,
        `Available engineers across the platform: ${available}.`,
        `AMC contracts: ${amc}. Invoices: ${invoices}.`,
      ].join(" "),
    };
  }

  if (role === "engineer") {
    const subject = auth.subject;
    const [jobsByStatus, activeCount, presence] = await Promise.all([
      ServiceRequest.aggregate([
        { $match: { assignedEngineerId: subject } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      ServiceRequest.countDocuments({
        assignedEngineerId: subject,
        status: { $in: ACTIVE_JOB_STATUSES },
      }),
      EngineerPresence.findOne({ engineerUserId: subject }).lean(),
    ]);
    const statuses = Object.fromEntries(jobsByStatus.map((s) => [s._id, s.count]));
    return {
      role,
      facts: [
        `You have ${activeCount} active assigned jobs. Your jobs by status: ${JSON.stringify(statuses)}.`,
        presence
          ? `Your availability is ${presence.availability}${presence.locationUpdatedAt ? " with a shared location" : ""}.`
          : "You have not shared a location or availability yet.",
      ].join(" "),
    };
  }

  if (role === "vendor") {
    return {
      role,
      facts: "You are signed in as a service partner manager. Use the partner workspace to review assignments and engineers.",
    };
  }

  if (role === "customer") {
    return {
      role,
      facts: "You are signed in as a customer. Use the client app to create and track your own service requests.",
    };
  }

  return { role, facts: "No verified role-specific data is available." };
}
