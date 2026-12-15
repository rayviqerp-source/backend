# RAYVIQ Backend

API and services for the RAYVIQ solar-inverter service platform.

The platform connects customers, OEM service managers, service partners and
certified field engineers across one workflow: **request → assignment →
visit → digital service report → OEM review → closure**.

| Repo | Stack | Purpose |
| --- | --- | --- |
| [`rayviqerp-source/frontend`](https://github.com/rayviqerp-source/frontend) | Next.js 16, React 19, Tailwind v4 | Web app, marketplace and role portals (currently a fully interactive client-side demo with a seeded dataset) |
| `rayviqerp-source/backend` (this repo) | TBD | REST/JSON API, persistence, auth, dispatch engine, integrations |

## Status

This repository hosts the RAYVIQ API. The frontend currently runs in demo
mode: all state lives in a client-side store (`frontend/lib/store.tsx` +
`frontend/lib/seed.ts`) persisted to `localStorage`. The API contracts below
are the target that the backend must implement so the demo store can be
swapped for real endpoints.

The **inverter repair service request** module is already implemented against
those contracts — see [`docs/repair-requests-api.md`](docs/repair-requests-api.md).

## Stack

| Concern | Choice |
| --- | --- |
| Runtime | Node.js 20+ (ESM) |
| HTTP | Express 4 |
| Persistence | MongoDB via Mongoose 8 |
| Auth | JWT access + refresh tokens (`jsonwebtoken`) |
| Uploads | Cloudinary (repair photos) |

## Planned API surface

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`, `POST /auth/logout` |
| Engineers | `GET /engineers`, `GET /engineers/:id`, `PATCH /engineers/:id`, `GET /engineers/:id/availability` |
| Sites & equipment | `GET /sites`, `GET /sites/:id`, `GET /equipment`, `GET /equipment/:id` |
| Tickets | `GET /tickets`, `POST /tickets`, `GET /tickets/:id`, `PATCH /tickets/:id/status` |
| Assignments | `GET /assignments`, `POST /assignments/:id/offer`, `POST /assignments/:id/accept`, `POST /assignments/:id/reject` |
| Visits | `GET /visits`, `POST /visits/:id/check-in`, `POST /visits/:id/report` |
| AMC | `GET /amc/contracts`, `POST /amc/contracts`, `GET /amc/visits` |
| OEM | `GET /oem/products`, `GET /oem/customers`, `GET /oem/reports` |
| Inverter repair | `GET /repair-companies`, `PATCH /repair-companies/:id`, `GET /repair-requests`, `POST /repair-requests`, `GET /repair-requests/:id`, `POST /repair-requests/:id/respond`, `PATCH /repair-requests/:id/status` |
| Uploads | `POST /uploads/photo` |
| Notifications | `GET /notifications`, `POST /notifications/:id/read` |
| Audit | `GET /audit`, `GET /timeline/:entityType/:entityId` |

### Conventions

- **Auth** — JWT access token + refresh token; role claims mirror the demo
  roles (`customer`, `engineer`, `vendor`, `oem`, `admin`).
- **Status machine** — ticket and assignment transitions are enforced exactly
  as in `frontend/lib/constants.ts` (`TICKET_TRANSITIONS`); invalid
  transitions must be rejected by the server. The repair module follows the
  same rule with `REPAIR_REQUEST_TRANSITIONS`
  (`pending → accepted → in_progress → completed`, `rejected` terminal).
- **Audit trail** — every state change writes an append-only audit entry and a
  timeline event, matching the demo behaviour in `frontend/lib/store.tsx`.
- **Errors** — RFC 7807 style problem details, `4xx` for validation,
  `409` for illegal transitions, `403` for permission failures.

## Conventions for this repo

- Keep secrets out of git — `.env` files are ignored (`.env.example` is not).
- One service per folder; migrations live next to the code they belong to.
- Open a pull request for every change; `main` stays deployable.

## Getting started

```bash
npm install
cp .env.example .env   # fill in MONGO_URI, JWT_SECRET and the Cloudinary keys
npm run seed           # seeds the repair companies, customers and demo requests
npm run dev            # http://localhost:4000/api
```

`GET /api/health` is the liveness probe.

## Deploying to Vercel

`vercel.json` routes all paths to the single Serverless Function in
`api/index.js`, which exports the Express app. The MongoDB connection is opened
lazily and reused across warm invocations — never at module load — so a slow or
blocked database produces a normal API error instead of
`500 FUNCTION_INVOCATION_FAILED`. `GET /api/health` does not touch the database.

Set these in the Vercel project's **Environment Variables** (the `.env` file is
git-ignored and is not deployed):

| Variable | Needed for |
| --- | --- |
| `MONGO_URI` | All data endpoints. Atlas Network Access must allow Vercel's egress IPs (or `0.0.0.0/0`), otherwise connection attempts time out. |
| `JWT_SECRET` | Signing access/refresh tokens |
| `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Token lifetimes (defaults: `2h`, `7d`) |
| `CORS_ORIGIN` | Browser origins, comma-separated. The shipped Vercel frontend is allowed in code as well. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Photo uploads |
| `GOOGLE_CLIENT_ID` | Google Sign-In |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Text assistant |
| `MONGO_SELECTION_TIMEOUT_MS` | Optional; defaults to `8000` (below Vercel's function timeout) |

If Atlas is slow from Vercel's region, raise the function timeout in
`vercel.json` rather than increasing `MONGO_SELECTION_TIMEOUT_MS` past it.

