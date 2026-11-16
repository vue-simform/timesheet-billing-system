# Timesheets & Project Billing (POC)

Contributors log hours against projects and tasks, managers approve weekly timesheets, and finance locks a month for invoicing. Once a month is locked, **no one** can change its entries. The database enforces this, not just the API.

**Stack:** Vue 3 (Vite, Pinia, Vue Router) · Express 5 (TypeScript) · PostgreSQL 16 · Prisma · Zod · JWT · Vitest + Supertest · Docker Compose

---

## Quick start (Docker)

```bash
cp .env.example .env
docker compose up --build
```

| Service | URL |
|---------|-----|
| Web app | http://localhost:8080 |
| API health | http://localhost:4000/api/health |
| Postgres | `localhost:5432` (user/pass/db from `.env`) |

On start, the server container runs `prisma migrate deploy`, then seeds demo data if the database has no users yet (`SEED_DEMO_DATA=true` is set only in `docker-compose.yml`).

## Demo users

All demo accounts use the password **`Demo@Pass2026`** (local demo data only).

| Email | Role | Manager | Lands on |
|-------|------|---------|----------|
| `finance@example.com` | Finance | – | Lock periods |
| `manager.a@example.com` | Manager (team A) | – | Approvals |
| `manager.b@example.com` | Manager (team B) | – | Approvals |
| `asha@example.com`, `ben@example.com`, `chloe@example.com` | Contributor | manager.a | My timesheet |
| `dev@example.com`, `elena@example.com`, `farid@example.com` | Contributor | manager.b | My timesheet |

Seeded projects (3 tasks each), entries Mon Oct 19 – Fri Oct 30, 2026 (8 h per contributor per weekday):

| Project | Timezone | Manager | Budget | Logged | Billable |
|---------|----------|---------|-------:|-------:|---------:|
| Atlas Billing Portal | America/New_York | A | 400 h | 150 h | 150 h |
| Beacon Mobile App | Europe/London | A | 300 h | 90 h | 45 h |
| Comet Data Platform | Asia/Kolkata | B | 350 h | 150 h | 150 h |
| Delta Support Desk | Australia/Sydney | B | 60 h | 90 h | 45 h (**over budget**) |

## Local development (without Docker for the app)

```bash
cp .env.example .env
docker compose up -d db          # just Postgres

cd server
npm install
npm run prisma:deploy            # apply migrations
npm run seed                     # demo data (skips if users exist)
npm run dev                      # http://localhost:4000

cd ../client
npm install
npm run dev                      # http://localhost:5173 (proxies /api -> :4000)
```

Wipe and re-seed the **dev** database: `cd server && npm run db:reset`.

### Tests

```bash
docker compose up -d db          # tests need Postgres
cd server && npm test
```

Integration tests use a separate `<db>_test` database (e.g. `timesheet_test`). Each run applies migrations with `migrate deploy`, truncates the tables, and loads the same deterministic seed. The setup refuses to run against any database whose name doesn't end in `_test`.

## Authentication

- `POST /api/auth/login {email, password}` checks the bcrypt hash (cost 12) and sets the JWT in an `HttpOnly; Secure; SameSite=Strict; Path=/api` cookie. The response body contains only the user profile, never the token.
- `GET /api/auth/me` returns the current user (the client calls it on load to restore the session).
- `POST /api/auth/logout` clears the cookie.
- Wrong email and wrong password return the same `401 Invalid email or password` with the same timing. Login is rate limited to 10 failed attempts per 15 min per IP.
- **Postman:** call login first; Postman stores the cookie and sends it on later `/api` requests.

## Project layout

```
server/
  prisma/            schema.prisma + migrations (incl. hand-written trigger SQL in Phase 4)
  src/
    config/          env loading + validation (Zod)
    routes/          URL -> controller wiring
    controllers/     HTTP in/out only
    services/        business rules + DB access
    middleware/      auth, roles, error handler
    validators/      Zod request schemas
    lib/             prisma client, logger
    utils/           HttpError
  tests/             Vitest + Supertest
client/
  src/
    api/             Axios instance
    stores/          Pinia stores
    router/          Vue Router + guards
    layouts/ views/  UI
```

---

## Design decisions

The spec leaves these open. Each choice and its reason is recorded here; to be confirmed with the TL at Demo 1.

| Topic | Decision | Why |
|-------|----------|-----|
| Where the lock lives | PostgreSQL `BEFORE INSERT/UPDATE/DELETE` trigger on `TimeEntry` + app-level pre-check | The trigger holds even if someone bypasses Express; the pre-check returns a clean 423 message |
| Lock granularity | Calendar month, by the date in the project's home timezone | Matches the invoicing cycle |
| Edit after submit, before approval | Editing moves the week back to **DRAFT** and writes an audit event | Less friction than blocking, and the manager never approves stale data |
| Edit after approval | Blocked (**409**) unless the manager rejects the week first | Approved = agreed with the manager |
| Implausible hours | Warn above **12 h/day** or **60 h/week**; hard reject above 24 h/day | The spec says warn, don't block |
| Timezone rule | `workDate` = date in the **project's home timezone**; client sends start time + its IANA timezone, server converts | One rule for billing, consistent month boundaries |
| Rollups | **Computed on read** with SQL `GROUP BY` + indexes (stretch: materialized view for locked months) | Always correct, nothing to keep in sync |
| Hours storage | `Decimal(5,2)`, 0.25 h increments | Avoids float rounding in invoices |
| Week definition | Monday to Sunday, in the project timezone | Simple, documented |
| Audit log | Append-only `AuditLog` (actor, action, entity, before/after JSON, timestamp), written in the same transaction as the change | Evidence for invoice disputes |
| JWT storage | **`httpOnly; Secure; SameSite=Strict` cookie** set by the server at login and cleared at logout. Never localStorage. The client keeps only the user profile (from `/api/auth/me`) in Pinia | localStorage is readable by any XSS. An httpOnly cookie isn't, and SameSite=Strict plus an Origin check on writes blocks CSRF for this same-origin app (changed from the original plan for security) |

### Error contract

| Status | Meaning |
|--------|---------|
| 400 | Validation failed (Zod) or malformed JSON |
| 401 | Missing or invalid token |
| 403 | Authenticated but not allowed (wrong role / not your report) |
| 404 | Not found, **also** returned for another user's entry ID so IDs aren't leaked |
| 409 | Conflict (e.g. editing an approved week) |
| 423 | Period locked (app pre-check, or the DB trigger's `PERIOD_LOCKED` mapped by the error handler) |

All errors use the shape `{ "error": { "code": "...", "message": "...", "details"?: ... } }`.

---

## Security & performance baseline

Full rules: [CLAUDE.md](CLAUDE.md) and [.claude/rules/](.claude/rules/).

| Area | In place |
|------|----------|
| HTTP | helmet headers, `x-powered-by` off, CORS allow-list (`CORS_ORIGINS`), 100kb JSON limit (413), `trust proxy` for nginx |
| Abuse | Rate limit 300 req/min per IP on `/api`; stricter `loginLimiter` (10 failed / 15 min) ready for Phase 1 |
| Session | JWT only in an `httpOnly; Secure; SameSite=Strict` cookie (`utils/authCookie.ts`), never in localStorage; `originCheck` rejects cross-origin writes (CSRF) |
| Errors | One JSON error shape, no stack traces or SQL leaked, `requestId` on 500s |
| Logging | Pino with `X-Request-Id` correlation; auth headers, cookies, passwords and tokens redacted; slow-query warnings (≥ `SLOW_QUERY_MS`) |
| Config | All env vars Zod-validated at boot; `JWT_SECRET` ≥ 32 chars |
| Auth | bcrypt cost 12, same 401 and timing for unknown email and wrong password, JWT pinned to HS256 with issuer/audience, token only read from the cookie, `Cache-Control: no-store` on all API responses, open-redirect-safe post-login redirect |
| Database | Native `uuid` keys; CHECK constraints (hours 0–24 in 0.25 steps, Monday week starts, whole-month locks, lowercase emails); composite FK so an entry's task always belongs to its project; append-only `AuditLog` trigger; FK indexes |
| Process | Request/header/keep-alive timeouts, graceful shutdown with a drain deadline, crash on unhandled rejections |
| Containers | Non-root server and nginx, multi-stage images with prod deps only, healthchecks, `no-new-privileges`, Postgres and API bound to 127.0.0.1 |
| Client delivery | nginx CSP + security headers, gzip, immutable caching for hashed assets, lazy-loaded routes, Axios 15s timeout |

---

## Phase status

- [x] **Phase 0** – Setup and skeleton (Demo Wed Nov 4)
- [x] **Phase 1** – Schema, seed, auth (Demo Fri Nov 6)
- [ ] Phase 2 – Time entries (Fri Nov 13)
- [ ] Phase 3 – Weekly submit, approval, audit (Tue Nov 17)
- [ ] Phase 4 – Period lock (Thu Nov 19)
- [ ] Phase 5 – Rollups and budget report (Mon Nov 23)
- [ ] Phase 6 – Hardening, tests, docs (Final: Wed Nov 25)

## Known notes

- `npm audit` in `server/` reports a high-severity advisory in `deepmerge-ts`, pulled in by the Prisma 6 CLI (`@prisma/config`). The only fix is Prisma 7, which is a breaking upgrade (driver adapters, new generator). It affects the migration CLI, not request handling, so we stay on Prisma 6 for this POC.
