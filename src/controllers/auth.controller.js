import { Customer } from "../models/customer.model.js";
import { findDemoIdentity } from "../data/demoIdentities.js";
import { signAccessToken, signRefreshToken, verifyToken } from "../middleware/auth.js";
import { unauthorizedProblem } from "../utils/problem.js";

/**
 * POST /api/auth/login
 *
 * Demo identity login. Customers sign in with their customer id, phone or
 * email; platform personas (service partner, engineer, admin) sign in with
 * their demo identity id.
 */
export async function login(req, res) {
  const identifier = String(req.body?.identifier ?? "").trim();
  if (!identifier) {
    throw unauthorizedProblem("Provide a customer id, phone, email or demo identity.");
  }

  const demo = findDemoIdentity(identifier);
  if (demo) {
    return res.json(issueTokens(demo));
  }

  const customer = await Customer.findOne({
    $or: [
      { customerId: identifier },
      { phone: identifier },
      { email: identifier.toLowerCase() },
    ],
  });

  if (!customer) {
    throw unauthorizedProblem("No account matches the supplied identifier.");
  }

  return res.json(
    issueTokens({
      subject: customer.customerId,
      role: "customer",
      name: customer.name,
      customerId: customer.customerId,
    }),
  );
}

/** POST /api/auth/refresh — exchanges a refresh token for a new access token. */
export async function refresh(req, res) {
  const token = req.body?.refreshToken;
  if (!token) {
    throw unauthorizedProblem("Provide a refresh token.");
  }

  let claims;
  try {
    claims = verifyToken(token, "refresh");
  } catch {
    throw unauthorizedProblem("The refresh token is invalid or has expired.");
  }

  const { typ, ...payload } = claims;
  return res.json({
    token: signAccessToken(payload),
    expiresIn: process.env.JWT_EXPIRES_IN ?? "2h",
  });
}

function issueTokens(identity) {
  const payload = {
    sub: identity.subject,
    role: identity.role,
    name: identity.name,
  };
  if (identity.customerId) payload.customerId = identity.customerId;
  if (identity.companyId) payload.companyId = identity.companyId;

  return {
    token: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
    user: {
      subject: identity.subject,
      role: identity.role,
      name: identity.name,
      customerId: identity.customerId ?? null,
      companyId: identity.companyId ?? null,
    },
  };
}
