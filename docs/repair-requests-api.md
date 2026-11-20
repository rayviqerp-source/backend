# Inverter Repair Service Request API

The repair module lets a customer send a repair request to a company
that provides repair services, lets that company accept or decline
it, and lets both sides track the job to completion.

It reuses the platform's existing entities instead of introducing a parallel
taxonomy:

| Concept | Entity | Notes |
| --- | --- | --- |
| Repair company | `ServicePartner` (`SP-0x`) | A service partner is already a repair company — it owns the field engineers who do the work. The same record powers the vendor panel and the repair directory. |
| Requester | `Customer` (`CUS-0xx`) | The customer account that raises the request. |
| Repair job | `RepairRequest` | New collection, scoped to one customer and one company. |

The frontend demo store (`frontend/lib/store.tsx`) mirrors this contract so
the UI can run before the API is connected.

---

## Authentication

`POST /api/auth/login` returns a JWT access token plus a refresh token.

```http
POST /api/auth/login
Content-Type: application/json

{ "identifier": "CUS-005" }
```

The identifier may be a customer id, a customer phone number, a customer
email or a platform demo identity (`USR-05` = service partner,
`USR-04` = engineer, `USR-06` / `USR-07` = platform admin).

The token carries the role claims documented in the repository README:

```json
{
  "sub": "USR-05",
  "role": "vendor",
  "name": "Neha Verma",
  "companyId": "SP-01"
}
```

| Role | Repair module access |
| --- | --- |
| `customer` | Raise requests, list and read **their own** requests |
| `vendor` | List and read **their own company's** requests, accept / decline / progress them |
| `engineer` | Read-only access to their own company's queue |
| `admin` | Read every request, manage the repair directory |
| `oem` | No access to repair requests (`403`) |

All requests except `/api/health`, `/api/auth/*` and the public repair
directory (`GET /api/repair-companies*` — guests browse vendors without
signing in) need `Authorization: Bearer <token>`.

---

## Status machine

```
pending ──▶ accepted ──▶ in_progress ──▶ completed
   │            │
   └────────────┴──▶ rejected
```

| From | To |
| --- | --- |
| `pending` | `accepted`, `rejected` |
| `accepted` | `in_progress`, `rejected` |
| `in_progress` | `completed` |
| `rejected` | — (terminal) |
| `completed` | — (terminal) |

Any other move is rejected with `409 Conflict`. Declining requires a reason —
the customer sees it on their tracker.

---

## Endpoints

### Repair directory

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/repair-companies` | **public — no auth** | List repair companies. Only `active` companies that offer repair work are returned unless an admin passes `?includeInactive=true`. Filters: `q`, `city`, `serviceMode`. Guests and signed-in users get the same listing. |
| `GET` | `/api/repair-companies/:companyId` | **public — no auth** | One repair company (including its `logoUrl`). |
| `PATCH` | `/api/repair-companies/:companyId` | admin | Manage the directory entry — `status` (`active` / `inactive`), `avgTurnaround`, `repairSpecialities`, `brandsServiced`, `serviceModes`, `rating`, `logoUrl`. |
| `PATCH` | `/api/repair-companies/:companyId/logo` | owning vendor / admin | Save the hosted company `logoUrl` returned by `/api/uploads/logo`. Vendors may only update their own company. |

### Repair requests

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/repair-requests` | any (scoped) | List requests. Customers see their own, vendors and engineers see their own company's, admins see everything. Filters: `status`, `companyId`, `customerId`, `page`, `limit` (max 200). |
| `POST` | `/api/repair-requests` | customer | Raise a repair request. |
| `GET` | `/api/repair-requests/:requestId` | owner / owning company / admin | Read one request with its timeline. |
| `POST` | `/api/repair-requests/:requestId/respond` | vendor (own company) / admin | Accept (`decision: "accepted"`) or decline (`decision: "rejected"`, `note` required). |
| `PATCH` | `/api/repair-requests/:requestId/status` | vendor (own company) / admin | Move the request along the pipeline (`status`, optional `note`). |

### Photo upload

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/uploads/photo` | customer / vendor / admin | Store a repair photo on Cloudinary. Body: `{ "name": "inverter.jpg", "dataUrl": "data:image/jpeg;base64,…" }`. Returns the `attachment` descriptor to pass to the request payload. Returns `503` when Cloudinary credentials are not configured. |
| `POST` | `/api/uploads/logo` | vendor / admin | Store a company logo under `rayviq/company-logos`. Body: `{ "name": "logo.png", "dataUrl": "data:image/png;base64,…", "partnerId": "SP-01" }`. Returns `{ logoUrl, logo }`; pass `logoUrl` to `PATCH /api/repair-companies/:companyId/logo`. Returns `503` when Cloudinary credentials are not configured. |

### Health

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness probe. |

---

## Creating a request

`inverter.productType` is optional and accepts `inverter` (default), `battery`
or `other`. The object key stays `inverter` for backwards compatibility; it
holds the equipment details for any supported product family. Brands and fault
categories are chosen by the client to match the product type.

```http
POST /api/repair-requests
Authorization: Bearer <customer token>
Content-Type: application/json

{
  "companyId": "SP-01",
  "contact": {
    "name": "Sunwise Retail Chain",
    "phone": "+91 98870 51005",
    "email": "facilities@sunwise.example",
    "address": "Chandkheda, Ahmedabad",
    "city": "Ahmedabad",
    "state": "Gujarat",
    "pincode": "380015"
  },
  "inverter": {
    "productType": "inverter",
    "brand": "Voltrix",
    "model": "VTX-3P-60K",
    "capacityKw": 60,
    "category": "string_inverter",
    "serialNumber": "VTX60K2400781",
    "yearOfInstallation": "2025"
  },
  "problem": {
    "category": "Inverter tripping frequently",
    "description": "Inverter trips on over-voltage every afternoon around 15:00 and stops generating.",
    "errorCode": "F-23"
  },
  "serviceMode": "on_site",
  "preferredDate": "2026-11-20",
  "attachment": { "name": "inverter-fault.jpg", "kind": "image", "sizeKb": 812 }
}
```

Response (`201`):

```json
{
  "requestId": "RPR-M8XK2P",
  "ref": "RPR-2026-0003",
  "customerId": "CUS-005",
  "companyId": "SP-01",
  "status": "pending",
  "contact": { "…": "…" },
  "inverter": { "…": "…" },
  "problem": { "…": "…" },
  "timeline": [
    {
      "at": "2026-11-16T10:15:00.000Z",
      "actor": "Sunwise Retail Chain",
      "actorRole": "customer",
      "type": "created",
      "title": "Repair request raised",
      "detail": "Inverter · Voltrix — Inverter tripping frequently",
      "toStatus": "pending"
    }
  ],
  "createdAt": "2026-11-16T10:15:00.000Z",
  "updatedAt": "2026-11-16T10:15:00.000Z"
}
```

---

## Errors

Every failure is an RFC 7807 problem document served as
`application/problem+json`:

```json
{
  "type": "https://rayviq.example/problems/validation-error",
  "title": "Validation failed",
  "status": 400,
  "detail": "One or more fields are invalid.",
  "instance": "/api/repair-requests",
  "code": "validation_failed",
  "errors": {
    "contact.phone": "Contact phone must be a valid 10-digit number.",
    "problem.description": "Problem description must be at least 10 characters."
  }
}
```

| Status | When |
| --- | --- |
| `400` | Field validation failed (`errors` lists every offending field) |
| `401` | Missing, malformed or expired token |
| `403` | The caller may not touch this request (wrong customer, wrong company or wrong role) |
| `404` | Unknown request or company |
| `409` | Illegal status transition |
| `422` | Semantically invalid action — unknown company, suspended company, decline without a reason |
| `503` | Photo uploads are not configured on this deployment |

---

## Collections

```js
service_partners   // repair companies (existing partner records + repair attributes)
customers          // requesters
repair_requests    // the repair jobs
```

`repair_requests` is indexed on `customerId`, on `companyId + status` and on
`status + createdAt` to keep the three access patterns fast.

---

## Running it locally

```bash
npm install
cp .env.example .env      # then fill in the values
npm run seed              # seeds the repair network
npm run dev               # http://localhost:4000/api
```

`MONGO_URI` may point at a local mongod
(`mongodb://127.0.0.1:27017/rayviq`) or the Atlas cluster in `.env`.
