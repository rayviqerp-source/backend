/**
 * RFC 7807 "problem details" helpers.
 *
 * Every error response the API produces uses this shape, as documented in the
 * repository README. The factories return `ProblemError` instances so they
 * can be thrown directly or handed to `next()`.
 */
const TYPE_BASE = "https://rayviq.example/problems";

export class ProblemError extends Error {
  constructor(body) {
    super(body.detail || body.title || "Request failed");
    this.name = "ProblemError";
    this.status = body.status;
    this.code = body.code;
    this.problemBody = body;
  }
}

export function problem({
  status = 500,
  title = "Unexpected error",
  detail = "",
  type = `${TYPE_BASE}/internal-error`,
  instance,
  errors,
  code,
}) {
  return new ProblemError({
    type,
    title,
    status,
    detail,
    instance: instance ?? "",
    ...(code ? { code } : {}),
    ...(errors ? { errors } : {}),
  });
}

export const validationProblem = (detail, errors, instance) =>
  problem({
    status: 400,
    title: "Validation failed",
    detail,
    type: `${TYPE_BASE}/validation-error`,
    code: "validation_failed",
    instance,
    errors,
  });

export const unauthorizedProblem = (detail = "Authentication required.", instance) =>
  problem({
    status: 401,
    title: "Unauthorized",
    detail,
    type: `${TYPE_BASE}/unauthorized`,
    code: "unauthorized",
    instance,
  });

export const forbiddenProblem = (detail = "You do not have access to this resource.", instance) =>
  problem({
    status: 403,
    title: "Forbidden",
    detail,
    type: `${TYPE_BASE}/forbidden`,
    code: "forbidden",
    instance,
  });

export const notFoundProblem = (detail = "Resource not found.", instance) =>
  problem({
    status: 404,
    title: "Not found",
    detail,
    type: `${TYPE_BASE}/not-found`,
    code: "not_found",
    instance,
  });

export const conflictProblem = (detail, instance, code = "illegal_transition") =>
  problem({
    status: 409,
    title: "Conflict",
    detail,
    type: `${TYPE_BASE}/conflict`,
    code,
    instance,
  });

export const unprocessableProblem = (detail, instance, code = "unprocessable") =>
  problem({
    status: 422,
    title: "Unprocessable entity",
    detail,
    type: `${TYPE_BASE}/${code}`,
    code,
    instance,
  });
