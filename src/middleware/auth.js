import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { forbiddenProblem, unauthorizedProblem } from "../utils/problem.js";

/**
 * Roles recognised by the API.
 *
 * The repository README defines the token role claims as
 * `customer | engineer | vendor | oem | admin`. The repair module uses:
 *   - customer → raises and tracks their own repair requests
 *   - vendor   → the repair company that services them
 *   - engineer → read-only access to the company queue
 *   - admin    → platform oversight and company management
 */
export const ROLES = ["customer", "engineer", "vendor", "oem", "admin"];

export function signAccessToken(payload) {
  /* Explicit type so access and refresh tokens can never be interchanged. */
  return jwt.sign({ ...payload, typ: "access" }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

export function signRefreshToken(payload) {
  return jwt.sign({ ...payload, typ: "refresh" }, env.jwtSecret, {
    expiresIn: env.jwtRefreshExpiresIn,
  });
}

export function verifyToken(token, expectedType) {
  const payload = jwt.verify(token, env.jwtSecret);
  if (expectedType && payload.typ !== expectedType) {
    throw new Error("Wrong token type");
  }
  return payload;
}

/** Reads the bearer token and attaches the claims to `req.auth`. */
export function authenticate(req, _res, next) {
  const header = req.get("authorization") || "";
  const [scheme, token] = header.split(" ");

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return next(unauthorizedProblem("Provide a bearer token to access this resource.", req.originalUrl));
  }

  try {
    const claims = verifyToken(token, "access");
    req.auth = {
      subject: claims.sub,
      role: claims.role,
      name: claims.name,
      customerId: claims.customerId,
      companyId: claims.companyId,
      /* OEM tenant identity for scoped authorization; undefined for others. */
      oemCompanyId: claims.oemCompanyId,
    };
    return next();
  } catch {
    return next(unauthorizedProblem("The access token is invalid or has expired.", req.originalUrl));
  }
}

/** Restricts a route to the listed roles. */
export function requireRole(...roles) {
  return function roleGuard(req, _res, next) {
    if (!req.auth) {
      return next(unauthorizedProblem("Authentication required.", req.originalUrl));
    }
    if (!roles.includes(req.auth.role)) {
      return next(
        forbiddenProblem(
          `This action requires one of: ${roles.join(", ")}. Your role is "${req.auth.role}".`,
          req.originalUrl,
        ),
      );
    }
    return next();
  };
}
