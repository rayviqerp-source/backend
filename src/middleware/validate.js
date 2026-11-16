import { validationProblem } from "../utils/problem.js";

/**
 * Small hand-rolled validation layer.
 *
 * The project has no schema-validation dependency yet, so the rules live
 * here as plain functions. Each validator returns an error message when the
 * value is invalid and `null` when it passes.
 */

export const isBlank = (v) => v === undefined || v === null || String(v).trim() === "";

export function requiredString(label, { min = 1, max = 500 } = {}) {
  return (value) => {
    if (isBlank(value)) return `${label} is required.`;
    const str = String(value).trim();
    if (str.length < min) return `${label} must be at least ${min} characters.`;
    if (str.length > max) return `${label} must be ${max} characters or fewer.`;
    return null;
  };
}

export function optionalString(label, { max = 500 } = {}) {
  return (value) => {
    if (isBlank(value)) return null;
    if (String(value).trim().length > max) return `${label} must be ${max} characters or fewer.`;
    return null;
  };
}

export function emailAddress(label = "Email") {
  return (value) => {
    if (isBlank(value)) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim())) {
      return `${label} must be a valid email address.`;
    }
    return null;
  };
}

export function phoneNumber(label = "Phone", { digits = 10 } = {}) {
  return (value) => {
    if (isBlank(value)) return `${label} is required.`;
    const count = String(value).replace(/\D/g, "").length;
    if (count < digits) return `${label} must be a valid ${digits}-digit number.`;
    return null;
  };
}

export function numberInRange(label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  return (value) => {
    if (isBlank(value)) return null;
    const num = Number(value);
    if (!Number.isFinite(num)) return `${label} must be a number.`;
    if (num < min || num > max) return `${label} must be between ${min} and ${max}.`;
    return null;
  };
}

export function oneOf(label, allowed) {
  return (value) => {
    if (isBlank(value)) return null;
    if (!allowed.includes(value)) return `${label} must be one of: ${allowed.join(", ")}.`;
    return null;
  };
}

export function isoDate(label) {
  return (value) => {
    if (isBlank(value)) return null;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) return `${label} must be a valid date.`;
    return null;
  };
}

/**
 * Runs the rules against `req.body` (or another source object) and rejects
 * the request with a 400 problem document listing every failed field.
 *
 * Rule keys may use dotted paths (`contact.phone`) to address nested
 * payload objects.
 */
export function validate(rules, source = "body") {
  return function validationMiddleware(req, _res, next) {
    const payload = req[source] ?? {};
    const errors = {};

    for (const [field, rule] of Object.entries(rules)) {
      const message = rule(readPath(payload, field), payload);
      if (message) errors[field] = message;
    }

    if (Object.keys(errors).length > 0) {
      return next(
        validationProblem(
          "One or more fields are invalid.",
          errors,
          req.originalUrl,
        ),
      );
    }
    return next();
  };
}

/** Reads a possibly nested value using a dotted path. */
function readPath(source, path) {
  return path.split(".").reduce((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    return acc[key];
  }, source);
}
