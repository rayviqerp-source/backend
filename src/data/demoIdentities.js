/**
 * Demo platform identities.
 *
 * The API issues JWTs for the same demo personas the frontend exposes, so the
 * repair module can be exercised end to end before a real identity provider
 * is wired in. Customers authenticate against their own account record; the
 * platform personas below stand in for the workforce accounts.
 *
 * `email` mirrors the frontend seed (`frontend/lib/seed.ts`) so the partner
 * login form accepts the same demo credentials against the real API.
 */
export const DEMO_IDENTITIES = [
  {
    subject: "USR-05",
    role: "vendor",
    name: "Neha Verma",
    email: "neha@sunce.example",
    companyId: "SP-01",
    description: "Partner Manager · Sunce Renewable",
  },
  {
    subject: "USR-04",
    role: "engineer",
    name: "Vikram Singh",
    email: "vikram@sunce.example",
    companyId: "SP-01",
    description: "Field Engineer · Sunce Renewable",
  },
  {
    subject: "USR-06",
    role: "admin",
    name: "Arjun Nair",
    email: "arjun@rayviq.example",
    description: "RAYVIQ Super Admin",
  },
  {
    subject: "USR-07",
    role: "admin",
    name: "Kavita Rao",
    email: "kavita@rayviq.example",
    description: "RAYVIQ Operations Manager",
  },
];

/** Matches by subject id, display name or demo email (case-insensitive). */
export const findDemoIdentity = (identifier) => {
  const value = String(identifier ?? "").trim().toLowerCase();
  if (!value) return undefined;
  return DEMO_IDENTITIES.find(
    (identity) =>
      identity.subject.toLowerCase() === value ||
      identity.name.toLowerCase() === value ||
      identity.email?.toLowerCase() === value,
  );
};
