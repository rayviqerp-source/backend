import { problem } from "../utils/problem.js";

/** 404 handler for unknown routes. */
export function notFound(req, _res, next) {
  next(
    problem({
      status: 404,
      title: "Not found",
      detail: `No route matches ${req.method} ${req.originalUrl}.`,
      type: "https://rayviq.example/problems/not-found",
      code: "not_found",
      instance: req.originalUrl,
    }),
  );
}

/**
 * Central error handler — every failure leaves the API as an RFC 7807
 * problem document. Mongoose validation and cast errors are translated into
 * the same shape as the hand-rolled validators.
 */
export function errorHandler(err, req, res, _next) {
  let status = err.status ?? 500;
  let body = err.problemBody;

  if (!body) {
    if (err.name === "ValidationError" && err.errors) {
      const errors = Object.fromEntries(
        Object.entries(err.errors).map(([field, detail]) => [
          field,
          detail?.message ?? "Invalid value.",
        ]),
      );
      status = 400;
      body = problem({
        status,
        title: "Validation failed",
        detail: "One or more fields are invalid.",
        type: "https://rayviq.example/problems/validation-error",
        code: "validation_failed",
        instance: req.originalUrl,
        errors,
      });
    } else if (err.name === "CastError") {
      status = 400;
      body = problem({
        status,
        title: "Validation failed",
        detail: `Invalid value for "${err.path}".`,
        type: "https://rayviq.example/problems/validation-error",
        code: "validation_failed",
        instance: req.originalUrl,
      });
    } else {
      body = problem({
        status,
        title: status === 500 ? "Internal server error" : "Request failed",
        detail:
          status === 500
            ? "Something went wrong while processing the request."
            : err.message || "The request could not be processed.",
        type: `https://rayviq.example/problems/${err.code ?? "request-failed"}`,
        code: err.code,
        instance: req.originalUrl,
      });
    }
  }

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  }

  res.status(status).type("application/problem+json").json(body);
}
