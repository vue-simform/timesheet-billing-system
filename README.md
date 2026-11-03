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

The server container runs `prisma migrate deploy` before it starts.

## Local development (without Docker for the app)

```bash
cp .env.example .env
docker compose up -d db          # just Postgres

cd server
npm install
npm run prisma:deploy            # apply migrations
npm run dev                      # http://localhost:4000

cd ../client
npm install
npm run dev                      # http://localhost:5173 (proxies /api -> :4000)
```

Tests: `cd server && npm test`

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
| Process | Request/header/keep-alive timeouts, graceful shutdown with a drain deadline, crash on unhandled rejections |
| Containers | Non-root server and nginx, multi-stage images with prod deps only, healthchecks, `no-new-privileges`, Postgres and API bound to 127.0.0.1 |
| Client delivery | nginx CSP + security headers, gzip, immutable caching for hashed assets, lazy-loaded routes, Axios 15s timeout |

---

## Phase status

- [x] **Phase 0** – Setup and skeleton (Demo Wed Nov 4)
- [ ] Phase 1 – Schema, seed, auth (Fri Nov 6)
- [ ] Phase 2 – Time entries (Fri Nov 13)
- [ ] Phase 3 – Weekly submit, approval, audit (Tue Nov 17)
- [ ] Phase 4 – Period lock (Thu Nov 19)
- [ ] Phase 5 – Rollups and budget report (Mon Nov 23)
- [ ] Phase 6 – Hardening, tests, docs (Final: Wed Nov 25)

## Known notes

- `npm audit` in `server/` reports a high-severity advisory in `deepmerge-ts`, pulled in by the Prisma 6 CLI (`@prisma/config`). The only fix is Prisma 7, which is a breaking upgrade (driver adapters, new generator). It affects the migration CLI, not request handling, so we stay on Prisma 6 for this POC.
