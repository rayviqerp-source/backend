import { Router } from "express";
import {
  createAmc,
  createInvoice,
  createPlan,
  createPrice,
  getAmc,
  getInvoice,
  listAmc,
  listInvoices,
  listPlans,
  listPrices,
  updateAmcStatus,
  updateInvoiceStatus,
  updatePlan,
  updatePrice,
} from "../controllers/billing.controller.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  isBlank,
  numberInRange,
  oneOf,
  optionalString,
  requiredString,
  validate,
} from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const billingRouter = Router();

billingRouter.use(authenticate);



/* A positive amount is required; reused by plan/price/invoice validation. */
const positiveAmount = (label) => (value) => {
  if (isBlank(value)) return `${label} is required.`;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return `${label} must be a non-negative number.`;
  return null;
};
const positiveNumber = (label) => (value) => {
  if (isBlank(value)) return `${label} is required.`;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return `${label} must be greater than zero.`;
  return null;
};
/* PATCH routes accept partial bodies, so blank means "no change". */
const optionalAmount = (label) => (value) => {
  if (isBlank(value)) return null;
  const num = Number(value);
  return !Number.isFinite(num) || num < 0 ? `${label} must be a non-negative number.` : null;
};
const optionalPositive = (label) => (value) => {
  if (isBlank(value)) return null;
  const num = Number(value);
  return !Number.isFinite(num) || num <= 0 ? `${label} must be greater than zero.` : null;
};

/* ---------------- AMC plans ---------------- */
billingRouter.post(
  "/plans",
  requireRole("admin"),
  validate({
    name: requiredString("Plan name", { min: 2, max: 120 }),
    description: optionalString("Description", { max: 1000 }),
    price: positiveAmount("Price"),
    durationMonths: positiveNumber("Duration"),
    coverage: optionalString("Coverage", { max: 2000 }),
  }),
  asyncHandler(createPlan),
);
billingRouter.get("/plans", requireRole("admin", "oem"), asyncHandler(listPlans));
billingRouter.patch(
  "/plans/:planId",
  requireRole("admin"),
  validate({
    name: optionalString("Plan name", { max: 120 }),
    description: optionalString("Description", { max: 1000 }),
    price: optionalAmount("Price"),
    durationMonths: optionalPositive("Duration"),
    coverage: optionalString("Coverage", { max: 2000 }),
    status: oneOf("Status", ["active", "inactive"]),
  }),
  asyncHandler(updatePlan),
);

/* ---------------- Customer AMC records ---------------- */
billingRouter.post(
  "/amc",
  requireRole("admin", "oem"),
  validate({
    customerRef: requiredString("Customer reference", { min: 2, max: 120 }),
    customerName: requiredString("Customer name", { min: 2, max: 150 }),
    planId: requiredString("Plan", { min: 2, max: 60 }),
    startDate: requiredString("Start date", { min: 4, max: 40 }),
    endDate: requiredString("End date", { min: 4, max: 40 }),
    price: positiveAmount("Price"),
    siteRef: optionalString("Site reference", { max: 150 }),
  }),
  asyncHandler(createAmc),
);
billingRouter.get("/amc", requireRole("admin", "oem"), asyncHandler(listAmc));
billingRouter.get("/amc/:recordId", requireRole("admin", "oem"), asyncHandler(getAmc));
billingRouter.patch(
  "/amc/:recordId/status",
  requireRole("admin", "oem"),
  validate({ status: oneOf("Status", ["active", "expired", "cancelled"]) }),
  asyncHandler(updateAmcStatus),
);

/* ---------------- Service prices ---------------- */
billingRouter.post(
  "/prices",
  requireRole("admin"),
  validate({
    serviceType: requiredString("Service type", { min: 2, max: 120 }),
    price: positiveAmount("Price"),
    description: optionalString("Description", { max: 1000 }),
  }),
  asyncHandler(createPrice),
);
billingRouter.get("/prices", requireRole("admin", "oem"), asyncHandler(listPrices));
billingRouter.patch(
  "/prices/:priceId",
  requireRole("admin"),
  validate({
    serviceType: optionalString("Service type", { max: 120 }),
    price: optionalAmount("Price"),
    description: optionalString("Description", { max: 1000 }),
    status: oneOf("Status", ["active", "inactive"]),
  }),
  asyncHandler(updatePrice),
);

/* ---------------- Invoices ---------------- */
billingRouter.post(
  "/invoices",
  requireRole("admin", "oem"),
  validate({
    customerRef: requiredString("Customer reference", { min: 2, max: 120 }),
    customerName: requiredString("Customer name", { min: 2, max: 150 }),
    lineItemDescription: requiredString("Line item", { min: 3, max: 500 }),
    amount: positiveNumber("Amount"),
    tax: numberInRange("Tax", { min: 0, max: 1e9 }),
    totalAmount: positiveNumber("Total amount"),
    invoiceDate: optionalString("Invoice date", { max: 40 }),
    dueDate: requiredString("Due date", { min: 4, max: 40 }),
    serviceRequestId: optionalString("Service request", { max: 80 }),
    amcRecordId: optionalString("AMC record", { max: 80 }),
  }),
  asyncHandler(createInvoice),
);
billingRouter.get("/invoices", requireRole("admin", "oem"), asyncHandler(listInvoices));
billingRouter.get("/invoices/:invoiceNumber", requireRole("admin", "oem"), asyncHandler(getInvoice));
billingRouter.patch(
  "/invoices/:invoiceNumber/status",
  requireRole("admin", "oem"),
  validate({ paymentStatus: oneOf("Payment status", ["pending", "paid", "partially_paid", "cancelled"]) }),
  asyncHandler(updateInvoiceStatus),
);
