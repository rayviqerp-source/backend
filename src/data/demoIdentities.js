/**
 * Demo platform identities.
 *
 * The API issues JWTs for the same demo personas the frontend exposes, so the
 * repair module can be exercised end to end before a real identity provider
 * is wired in. Customers authenticate against their own account record; the
 * platform personas below stand in for the workforce accounts.
 */
export const DEMO_IDENTITIES = [
  {
    subject: "USR-05",
    role: "vendor",
    name: "Neha Verma",
    companyId: "SP-01",
    description: "Partner Manager · BrightField Services",
  },
  {
    subject: "USR-04",
    role: "engineer",
    name: "Vikram Singh",
    companyId: "SP-01",
    description: "Field Engineer · BrightField Services",
  },
  {
    subject: "USR-06",
    role: "admin",
    name: "Arjun Nair",
    description: "RAYVIQ Super Admin",
  },
  {
    subject: "USR-07",
    role: "admin",
    name: "Kavita Rao",
    description: "RAYVIQ Operations Manager",
  },
];

export const findDemoIdentity = (identifier) =>
  DEMO_IDENTITIES.find(
    (identity) =>
      identity.subject.toLowerCase() === identifier.toLowerCase() ||
      identity.name.toLowerCase() === identifier.toLowerCase(),
  );
