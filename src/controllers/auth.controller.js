import { Customer } from "../models/customer.model.js";
import { User } from "../models/user.model.js";
import { OemInvitation } from "../models/oemInvitation.model.js";
import { findDemoIdentity } from "../data/demoIdentities.js";
import { env } from "../config/env.js";
import { signAccessToken, signRefreshToken, verifyToken } from "../middleware/auth.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { hashInvitationToken } from "./oemCompany.controller.js";
import { conflictProblem, unauthorizedProblem, validationProblem } from "../utils/problem.js";

/** Map a workspace role onto the token role the API authorises against. */
const TOKEN_ROLE = {
  oem_admin: "oem",
  oem_service_manager: "oem",
  oem_service_executive: "oem",
  partner_manager: "vendor",
  engineer: "engineer",
  super_admin: "admin",
  ops_manager: "admin",
  support_executive: "admin",
};

const GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";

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

  /* Registered workspace accounts authenticate with email + password. */
  const password = String(req.body?.password ?? "");
  if (identifier.includes("@") && password) {
    const user = await User.findOne({ email: identifier.toLowerCase() });
    if (user) {
      if (!verifyPassword(password, user.passwordHash)) {
        throw unauthorizedProblem("The password is incorrect.");
      }
      const tokenRole = TOKEN_ROLE[user.role] ?? "oem";
      return res.json(
        issueTokens({
          subject: user.id,
          role: tokenRole,
          name: user.name,
          platformRole: user.role,
          company: user.company,
          /* Company claim only for an active, invitation-verified member.
             Pending / suspended / legacy accounts get no OEM access. */
          ...(tokenRole === "oem" &&
          user.membershipStatus === "active" &&
          user.oemCompanyId
            ? { oemCompanyId: user.oemCompanyId }
            : {}),
        }),
      );
    }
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

  /* Strip all JWT-issued metadata before re-signing (exp/iat would conflict
     with the new expiresIn), keeping only the application claims. */
  const { typ, iat, exp, ...payload } = claims;
  return res.json({
    token: signAccessToken(payload),
    expiresIn: process.env.JWT_EXPIRES_IN ?? "2h",
  });
}

/**
 * POST /api/auth/google
 *
 * Verifies a Google ID token on the server (GIS gives the browser a JWT that
 * must never be trusted as-is), then reuses the existing token issuer. No
 * database writes: the client maps the verified email to its local demo
 * customer, creating one when it has not seen this Google account before.
 */
export async function googleLogin(req, res) {
  const idToken = String(req.body?.idToken ?? "").trim();
  if (!idToken) {
    throw unauthorizedProblem("Provide a Google ID token.");
  }
  if (!env.googleClientId) {
    throw unauthorizedProblem("Google Sign-In is not configured on this server.");
  }

  let profile;
  try {
    const response = await fetch(
      `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`,
    );
    if (!response.ok) throw new Error("tokeninfo rejected the token");
    profile = await response.json();
  } catch {
    throw unauthorizedProblem("The Google ID token could not be verified.");
  }

  const email = String(profile.email ?? "").toLowerCase();
  const name = String(profile.name ?? email.split("@")[0] ?? "");
  // tokeninfo returns email_verified as string "true" or boolean true, and
  // iss as either "accounts.google.com" or "https://accounts.google.com".
  const issuer = String(profile.iss ?? "").replace(/^https:\/\//, "");
  const emailVerified =
    profile.email_verified === true || String(profile.email_verified).toLowerCase() === "true";
  const checks = {
    audienceMatch: String(profile.aud ?? "") === env.googleClientId,
    issuerOk: issuer === "accounts.google.com",
    emailVerified,
    hasEmail: Boolean(email),
    hasSubject: Boolean(profile.sub),
    notExpired: Number(profile.exp) * 1000 > Date.now(),
  };
  if (Object.values(checks).some((ok) => !ok)) {
    const failed = Object.entries(checks)
      .filter(([, ok]) => !ok)
      .map(([key]) => key);
    // Booleans only — never log the token, email or client ID.
    console.warn("[google] ID token validation failed:", checks);
    throw unauthorizedProblem(
      `The Google ID token is invalid or its email is unverified (failed: ${failed.join(", ")}).`,
    );
  }

  const customer = await Customer.findOne({ email });
  return res.json({
    ...issueTokens({
      subject: customer?.customerId ?? `google-${String(profile.sub).slice(0, 24)}`,
      role: "customer",
      name,
      ...(customer ? { customerId: customer.customerId } : {}),
    }),
    profile: { email, name },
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
  if (identity.platformRole) payload.platformRole = identity.platformRole;
  if (identity.company) payload.company = identity.company;
  /* Only OEM tokens carry the company identity used for scoped authorization. */
  if (identity.role === "oem" && identity.oemCompanyId) {
    payload.oemCompanyId = identity.oemCompanyId;
  }

  return {
    token: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
    user: {
      subject: identity.subject,
      role: identity.role,
      name: identity.name,
      customerId: identity.customerId ?? null,
      companyId: identity.companyId ?? null,
      platformRole: identity.platformRole ?? null,
      company: identity.company ?? null,
      oemCompanyId: identity.role === "oem" ? (identity.oemCompanyId ?? null) : null,
    },
  };
}

/**
 * POST /api/auth/register
 *
 * Creates a persistent workspace account in MongoDB and returns a session.
 * The frontend keeps the account in its local demo store too so the role-based
 * UI has a matching user record, but MongoDB is now the source of truth.
 */
export async function register(req, res) {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const role = String(req.body?.role ?? "oem_admin");
  const company = String(req.body?.company ?? "").trim();
  const invitationToken = String(req.body?.invitationToken ?? "").trim();

  const errors = {};
  if (name.length < 2) errors.name = "Enter your full name.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = "Enter a valid email.";
  if (password.length < 8) errors.password = "Use at least 8 characters.";
  if (!Object.hasOwn(TOKEN_ROLE, role)) errors.role = "Choose a valid role.";
  const tokenRoleForRegistration = TOKEN_ROLE[role];
  if (tokenRoleForRegistration === "oem" && !invitationToken) {
    errors.invitationToken = "An OEM invitation token is required.";
  }
  if (Object.keys(errors).length) throw validationProblem("Check the highlighted fields.", errors, req.originalUrl);

  const emailTaken = await User.findOne({ email });
  if (emailTaken) throw conflictProblem("An account with this email already exists.", req.originalUrl, "email_taken");

  /* Resolve and atomically consume the invitation for OEM registrations. */
  let invitation = null;
  if (tokenRoleForRegistration === "oem") {
    const tokenHash = hashInvitationToken(invitationToken);
    invitation = await OemInvitation.findOne({
      tokenHash,
      used: false,
      expiresAt: { $gt: new Date() },
    });
    if (
      !invitation ||
      invitation.email.toLowerCase() !== email.toLowerCase() ||
      invitation.role !== role
    ) {
      throw validationProblem(
        "The invitation is invalid, expired or does not match this email and role.",
        { invitationToken: "Invalid invitation." },
        req.originalUrl,
      );
    }
    /* Single-use claim — a concurrent second use finds used: true. */
    const claimed = await OemInvitation.findOneAndUpdate(
      { tokenHash, used: false },
      { $set: { used: true } },
      { new: true },
    );
    if (!claimed) {
      throw validationProblem("This invitation has already been used.", {
        invitationToken: "Invitation already used.",
      }, req.originalUrl);
    }
  }

  const user = await User.create({
    name,
    email,
    passwordHash: hashPassword(password),
    role,
    /* Company label is informational for OEM users; identity comes from the
       invitation-linked company record, never from this client field. */
    company: tokenRoleForRegistration === "oem" ? "" : company,
    ...(invitation
      ? {
          oemCompanyId: invitation.companyId,
          membershipStatus: "active",
        }
      : {}),
    phone: String(req.body?.phone ?? "").trim(),
    city: String(req.body?.city ?? "").trim(),
    state: String(req.body?.state ?? "").trim(),
  });

  return res.status(201).json(
    issueTokens({
      subject: user.id,
      role: TOKEN_ROLE[user.role],
      name: user.name,
      platformRole: user.role,
      company: user.company,
      oemCompanyId: user.oemCompanyId,
    }),
  );
}
