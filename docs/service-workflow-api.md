# OEM → Engineer service workflow API (additional endpoints)

This document describes the workflow endpoints added on top of the existing
`service-management` module. They are **additive**: no existing collection or
endpoint was removed, and the repair-request module is untouched.

Token roles are the ones already issued by `/api/auth/login`
(`super_admin`/`ops_manager`/`support_executive` → `admin`, OEM employees →
`oem`, field engineers → `engineer`, `partner_manager` → `vendor`).

---

## 1. Engineer onboarding & Super Admin verification

Collections: `engineer_profiles` (new). It complements — not duplicates —
`workspace_users` (authentication) and `engineer_presence` (live GPS/availability).

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/engineer-profiles/me` | engineer | Create/update the signed-in engineer's profile. Sets `verificationStatus: "pending"` and clears any earlier review. Identity comes from the JWT. |
| `GET` | `/api/engineer-profiles/me` | engineer | Read own onboarding state. |
| `GET` | `/api/engineer-profiles` | admin | Verification queue. Filters: `verificationStatus`, `page`, `limit` (max 200). |
| `GET` | `/api/engineer-profiles/:engineerUserId` | self / admin | One profile. |
| `POST` | `/api/engineer-profiles/:engineerUserId/review` | admin | `{ decision: "approved" \| "rejected", remarks }`. Rejection requires remarks. Optimistic concurrency (`409` on a stale review). |

`POST /me` body (all fields validated server-side):

```json
{
  "fullName": "Vikram Singh",
  "phone": "+919410022004",
  "email": "vikram@sunce.example",
  "city": "Jaipur", "state": "Rajasthan", "pincode": "302013",
  "skills": ["string_inverter", "diagnostics"],
  "brandsServiced": ["Voltrix", "Helios"],
  "productExpertise": ["on_site_repair"],
  "serviceRadiusKm": 50,
  "maxConcurrentJobs": 3,
  "documents": [ { "type": "certification", "name": "SECC certificate", "url": "https://…" } ]
}
```

Documents are URL references only — binaries are never stored in this
collection. At most 10 documents are accepted.

**Verification gates assignment**: `POST /service/requests/:id/assign` refuses
an engineer whose profile exists but is `pending`/`rejected`. Legacy engineers
with no profile remain assignable so existing deployments keep working.

---

## 2. Ranked engineer recommendation (skills / availability / workload / distance)

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/service/requests/:requestId/recommended-engineers` | **admin only** | Ranked shortlist. Engineer selection/assignment is a RAYVIQ Super Admin operation; OEM/Vendor cannot access it. |

Query options: `limit` (default 5, max 20), `verifiedOnly=true`,
`skills=comma,separated` (extra required skill tokens on top of the request's
inverter brand).

Each candidate includes `score`, component scores, `matchedSkills`,
`distanceKm`, `radiusKm`, `withinRadius`, `availability`, `activeJobs`,
`maxConcurrentJobs`, `atCapacity`, `verificationStatus` and human-readable
`reasons`. Engineers at capacity are excluded by default. The existing
`/nearest-engineers` (distance only, admin) endpoint is unchanged.

Scoring weights: skill 40, proximity 25, availability 15, workload 20. Skill
matching derives expertise from `brandsServiced + skills + productExpertise`
against the request's `inverterBrand` (plus any `skills` query tokens).
Workload is read from active `service_requests`, never from a client value.

---

## 3. Engineer offer acceptance / rejection & fallback

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/service/requests/:requestId/accept` | assigned engineer | Shortcut for `status: "accepted"` (same transition machine as `PATCH /job-status`). |
| `POST` | `/api/service/requests/:requestId/reject-offer` | assigned engineer | `{ reason }`. Only from `assigned`. Clears the assignment, returns the request to `under_review`, records a `rejected_by_engineer` history entry + timeline event, and releases the engineer's availability when no other active job remains. A Super Admin can then reassign it. |

---

## 4. Reliability & tracking fixes on existing endpoints

- `GET /api/service/requests` and `GET /api/service/requests/overview` now
  honour the client's `?status=` filter, so OEM request tracking counts match
  the rows shown.
- `POST /api/service/requests/:requestId/assign` now moves a `submitted` /
  `under_review` request to `assigned` atomically (with a timeline event), so
  there is no window where an engineer is assigned but the intake status is
  stale. The compensation path on a presence-write failure now also restores
  the original status and timeline.

---

## 5. Service completion reports: engineer → RAYVIQ → OEM

The assigned engineer submits the report (`PUT /service/requests/:id/report`,
unchanged contract). On submission the request moves to `report_submitted`
and the report's `reviewStatus` becomes `submitted`. The OEM does **not** see
the report yet.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/service/requests/my-reports` | engineer | The signed-in engineer's report history with review state. |
| `GET` | `/api/service/requests/reports` | admin | Review queue. Filter `reviewStatus`: `submitted`, `needs_rework`, `forwarded`. |
| `PATCH` | `/api/service/requests/:requestId/report-review` | admin | `{ decision: "forward" \| "rework", remarks }`. |

- `forward` → `reviewStatus: "forwarded"`, `forwardedAt`, request `completed`;
  the OEM can now read the report.
- `rework` → `reviewStatus: "needs_rework"`, request back to `in_progress`;
  remarks are required and the engineer resubmits.
- A report whose `reviewStatus` exists but is not forwarded/approved is masked
  (`report: null`, `reportPendingReview: true`) for OEM callers on
  `GET /service/requests` and `GET /service/requests/:id`. Legacy reports
  without a review status stay visible.

---

## 6. Vendor self-registration

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/repair-companies/register` | vendor | Creates a **new** `ServicePartner` entry (`SP-<random>`), `status: "inactive"` pending Super Admin activation via the existing admin `PATCH /api/repair-companies/:companyId`. Ownership is recorded in `ownerUserId`. An account can register once (`409` on a second attempt). |

OEM registration remains invitation-based (`POST /api/oem-companies/:id/invitations`
→ `POST /api/auth/register`), unchanged.

---

## Tests

```bash
npm test        # node:test — status machine, matching scoring, app smoke
```
