import { randomBytes } from "node:crypto";
import { AmcPlan } from "../models/amcPlan.model.js";
import { CustomerAmc } from "../models/customerAmc.model.js";
import { ServicePrice } from "../models/servicePrice.model.js";
import { Invoice } from "../models/invoice.model.js";
import { OemCompany } from "../models/oemCompany.model.js";
import { ServiceRequest } from "../modules/service-management/models/serviceRequest.model.js";
import {
  notFoundProblem,
  unprocessableProblem,
  conflictProblem,
} from "../utils/problem.js";

/* ---------------- id + view helpers ---------------- */

async function uniqueId(model, field, prefix) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${prefix}-${randomBytes(6).toString("hex").toUpperCase()}`;
    if (!(await model.exists({ [field]: candidate }))) return candidate;
  }
  throw new Error(`Could not generate a unique ${field}.`);
}

async function nextInvoiceNumber() {
  const year = new Date().getUTCFullYear();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `INV-${year}-${randomBytes(4).toString("hex").toUpperCase()}`;
    if (!(await Invoice.exists({ invoiceNumber: candidate }))) return candidate;
  }
  throw new Error("Could not generate a unique invoice number.");
}

const planView = (d) => ({
  planId: d.planId,
  name: d.name,
  description: d.description || "",
  price: d.price,
  durationMonths: d.durationMonths,
  coverage: d.coverage || "",
  status: d.status,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

const amcView = (d) => ({
  recordId: d.recordId,
  oemCompanyId: d.oemCompanyId,
  customerRef: d.customerRef,
  customerName: d.customerName,
  siteRef: d.siteRef || "",
  planId: d.planId,
  startDate: d.startDate,
  endDate: d.endDate,
  price: d.price,
  status: d.status,
  createdBy: d.createdBy,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

const priceView = (d) => ({
  priceId: d.priceId,
  serviceType: d.serviceType,
  price: d.price,
  description: d.description || "",
  status: d.status,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

const invoiceView = (d) => ({
  invoiceNumber: d.invoiceNumber,
  oemCompanyId: d.oemCompanyId,
  customerRef: d.customerRef,
  customerName: d.customerName,
  serviceRequestId: d.serviceRequestId || null,
  amcRecordId: d.amcRecordId || null,
  lineItemDescription: d.lineItemDescription,
  amount: d.amount,
  tax: d.tax,
  totalAmount: d.totalAmount,
  paymentStatus: d.paymentStatus,
  invoiceDate: d.invoiceDate,
  dueDate: d.dueDate,
  createdBy: d.createdBy,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
});

/** Company from JWT for OEM; Admin may act on any existing company. */
async function resolveCompany(req, body) {
  if (req.auth.role === "oem") return req.auth.oemCompanyId;
  const companyId = String(body?.oemCompanyId ?? "").trim();
  if (!companyId) {
    throw unprocessableProblem("oemCompanyId is required for Admin-created records.", req.originalUrl);
  }
  if (!(await OemCompany.exists({ companyId }))) {
    throw unprocessableProblem("The OEM company does not exist.", req.originalUrl);
  }
  return companyId;
}

function rejectClientCompany(req, body) {
  if (
    req.auth.role === "oem" &&
    body?.oemCompanyId !== undefined &&
    String(body.oemCompanyId).trim() !== req.auth.oemCompanyId
  ) {
    throw unprocessableProblem("Company identity comes from the authenticated session.", req.originalUrl);
  }
}

/* ---------------- AMC plans (Admin-managed) ---------------- */

export async function createPlan(req, res) {
  const plan = await AmcPlan.create({
    planId: await uniqueId(AmcPlan, "planId", "AMCP"),
    name: String(req.body.name).trim(),
    description: String(req.body.description ?? "").trim(),
    price: Number(req.body.price),
    durationMonths: Number(req.body.durationMonths),
    coverage: String(req.body.coverage ?? "").trim(),
    status: "active",
  });
  return res.status(201).json(planView(plan));
}

export async function listPlans(_req, res) {
  const plans = await AmcPlan.find().sort({ name: 1 }).lean();
  return res.json({ count: plans.length, plans: plans.map(planView) });
}

export async function updatePlan(req, res) {
  const plan = await AmcPlan.findOne({ planId: req.params.planId });
  if (!plan) throw notFoundProblem("AMC plan not found.", req.originalUrl);
  const body = req.body ?? {};
  if (body.name !== undefined) plan.name = String(body.name).trim();
  if (body.description !== undefined) plan.description = String(body.description).trim();
  if (body.price !== undefined) plan.price = Number(body.price);
  if (body.durationMonths !== undefined) plan.durationMonths = Number(body.durationMonths);
  if (body.coverage !== undefined) plan.coverage = String(body.coverage).trim();
  if (body.status !== undefined) plan.status = String(body.status).trim();
  await plan.save();
  return res.json(planView(plan));
}

/* ---------------- Customer AMC records ---------------- */

export async function createAmc(req, res) {
  const body = req.body ?? {};
  rejectClientCompany(req, body);
  const companyId = await resolveCompany(req, body);

  const plan = await AmcPlan.findOne({ planId: String(body.planId ?? "").trim() });
  if (!plan) throw unprocessableProblem("The AMC plan does not exist.", req.originalUrl);

  const startDate = new Date(body.startDate);
  const endDate = new Date(body.endDate);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
    throw unprocessableProblem("Provide a valid start date and a later end date.", req.originalUrl);
  }

  const record = await CustomerAmc.create({
    recordId: await uniqueId(CustomerAmc, "recordId", "AMC"),
    oemCompanyId: companyId,
    customerRef: String(body.customerRef).trim(),
    customerName: String(body.customerName).trim(),
    siteRef: String(body.siteRef ?? "").trim(),
    planId: plan.planId,
    startDate,
    endDate,
    price: Number(body.price ?? plan.price),
    status: "active",
    createdBy: req.auth.subject || req.auth.name,
  });
  return res.status(201).json(amcView(record));
}

export async function listAmc(req, res) {
  const filter = req.auth.role === "admin" ? {} : { oemCompanyId: req.auth.oemCompanyId };
  const records = await CustomerAmc.find(filter).sort({ createdAt: -1 }).lean();
  return res.json({ count: records.length, records: records.map(amcView) });
}

export async function getAmc(req, res) {
  const record = await CustomerAmc.findOne({ recordId: req.params.recordId }).lean();
  if (!record) throw notFoundProblem("AMC record not found.", req.originalUrl);
  if (req.auth.role !== "admin" && record.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("AMC record not found.", req.originalUrl);
  }
  return res.json(amcView(record));
}

export async function updateAmcStatus(req, res) {
  const record = await CustomerAmc.findOne({ recordId: req.params.recordId });
  if (!record) throw notFoundProblem("AMC record not found.", req.originalUrl);
  if (req.auth.role !== "admin" && record.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("AMC record not found.", req.originalUrl);
  }
  record.status = String(req.body.status).trim();
  await record.save();
  return res.json(amcView(record));
}

/* ---------------- Service prices (Admin-managed) ---------------- */

export async function createPrice(req, res) {
  const price = await ServicePrice.create({
    priceId: await uniqueId(ServicePrice, "priceId", "PRC"),
    serviceType: String(req.body.serviceType).trim(),
    price: Number(req.body.price),
    description: String(req.body.description ?? "").trim(),
    status: "active",
  });
  return res.status(201).json(priceView(price));
}

export async function listPrices(_req, res) {
  const prices = await ServicePrice.find().sort({ serviceType: 1 }).lean();
  return res.json({ count: prices.length, prices: prices.map(priceView) });
}

export async function updatePrice(req, res) {
  const price = await ServicePrice.findOne({ priceId: req.params.priceId });
  if (!price) throw notFoundProblem("Service price not found.", req.originalUrl);
  const body = req.body ?? {};
  if (body.serviceType !== undefined) price.serviceType = String(body.serviceType).trim();
  if (body.price !== undefined) price.price = Number(body.price);
  if (body.description !== undefined) price.description = String(body.description).trim();
  if (body.status !== undefined) price.status = String(body.status).trim();
  await price.save();
  return res.json(priceView(price));
}

/* ---------------- Invoices ---------------- */

export async function createInvoice(req, res) {
  const body = req.body ?? {};
  rejectClientCompany(req, body);
  const companyId = await resolveCompany(req, body);

  const serviceRequestId = String(body.serviceRequestId ?? "").trim();
  const amcRecordId = String(body.amcRecordId ?? "").trim();
  if (!serviceRequestId && !amcRecordId) {
    throw unprocessableProblem("Link the invoice to a service request or an AMC record.", req.originalUrl);
  }
  if (serviceRequestId) {
    const request = await ServiceRequest.findOne({ requestId: serviceRequestId }).lean();
    if (!request || request.oemCompanyId !== companyId) {
      throw unprocessableProblem("The service request does not belong to this company.", req.originalUrl);
    }
  }
  if (amcRecordId) {
    const amc = await CustomerAmc.findOne({ recordId: amcRecordId }).lean();
    if (!amc || amc.oemCompanyId !== companyId) {
      throw unprocessableProblem("The AMC record does not belong to this company.", req.originalUrl);
    }
  }

  const amount = Number(body.amount);
  const tax = body.tax === undefined ? 0 : Number(body.tax);
  const total = Number(body.totalAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw unprocessableProblem("Amount must be a positive number.", req.originalUrl);
  }
  if (!Number.isFinite(tax) || tax < 0) {
    throw unprocessableProblem("Tax cannot be negative.", req.originalUrl);
  }
  if (!Number.isFinite(total) || Math.abs(total - (amount + tax)) > 0.01) {
    throw unprocessableProblem("Total must equal amount plus tax.", req.originalUrl);
  }

  const invoiceDate = new Date(body.invoiceDate ?? Date.now());
  const dueDate = new Date(body.dueDate);
  if (Number.isNaN(invoiceDate.getTime()) || Number.isNaN(dueDate.getTime()) || dueDate < invoiceDate) {
    throw unprocessableProblem("Provide a valid invoice date and a due date on or after it.", req.originalUrl);
  }

  const invoice = await Invoice.create({
    invoiceNumber: await nextInvoiceNumber(),
    oemCompanyId: companyId,
    customerRef: String(body.customerRef).trim(),
    customerName: String(body.customerName).trim(),
    serviceRequestId,
    amcRecordId,
    lineItemDescription: String(body.lineItemDescription).trim(),
    amount,
    tax,
    totalAmount: total,
    paymentStatus: "pending",
    invoiceDate,
    dueDate,
    createdBy: req.auth.subject || req.auth.name,
  });
  return res.status(201).json(invoiceView(invoice));
}

export async function listInvoices(req, res) {
  const filter = req.auth.role === "admin" ? {} : { oemCompanyId: req.auth.oemCompanyId };
  const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).lean();
  return res.json({ count: invoices.length, invoices: invoices.map(invoiceView) });
}

export async function getInvoice(req, res) {
  const invoice = await Invoice.findOne({ invoiceNumber: req.params.invoiceNumber }).lean();
  if (!invoice) throw notFoundProblem("Invoice not found.", req.originalUrl);
  if (req.auth.role !== "admin" && invoice.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("Invoice not found.", req.originalUrl);
  }
  return res.json(invoiceView(invoice));
}

export async function updateInvoiceStatus(req, res) {
  const invoice = await Invoice.findOne({ invoiceNumber: req.params.invoiceNumber });
  if (!invoice) throw notFoundProblem("Invoice not found.", req.originalUrl);
  if (req.auth.role !== "admin" && invoice.oemCompanyId !== req.auth.oemCompanyId) {
    throw notFoundProblem("Invoice not found.", req.originalUrl);
  }
  const status = String(req.body.paymentStatus ?? "").trim();
  if (!["pending", "paid", "partially_paid", "cancelled"].includes(status)) {
    throw conflictProblem("Invalid payment status.", req.originalUrl, "invalid_payment_status");
  }
  invoice.paymentStatus = status;
  await invoice.save();
  return res.json(invoiceView(invoice));
}
