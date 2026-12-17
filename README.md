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

The login page lists these accounts under **Demo accounts**. Clicking one fills in the form, and you still press **Sign in**. The list appears in `npm run dev` and in the Docker build (compose passes the `VITE_DEMO_LOGIN=true` build arg, next to `SEED_DEMO_DATA`). Any other production build leaves it out, and the demo password isn't in the bundle.

| Email | Role | Manager | Lands on |
|-------|------|---------|----------|
| `finance@example.com` | Finance | – | Lock periods |
| `manager.a@example.com` | Manager (team A) | – | Approvals |
| `manager.b@example.com` | Manager (team B) | – | Approvals |
| `asha@example.com`, `ben@example.com`, `chloe@example.com` | Contributor | manager.a | My timesheet |
| `dev@example.com`, `elena@example.com`, `farid@example.com` | Contributor | manager.b | My timesheet |
| `gita@example.com` | Contributor (no seeded hours) | manager.a | My timesheet (empty) |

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

Integration tests use a separate `<db>_test` database (e.g. `timesheet_test`). Each run drops the test schema, applies every migration with `migrate deploy`, and loads the same deterministic seed. The setup refuses to run against any database whose name doesn't end in `_test`.

## Authentication

- `POST /api/auth/login {email, password}` checks the bcrypt hash (cost 12) and sets the JWT in an `HttpOnly; Secure; SameSite=Strict; Path=/api` cookie. The response body contains only the user profile, never the token.
- `GET /api/auth/me` returns the current user (the client calls it on load to restore the session).
- `POST /api/auth/logout` clears the cookie.
- Wrong email and wrong password return the same `401 Invalid email or password` with the same timing. Login is rate limited to 10 failed attempts per 15 min per IP.
- **Postman:** call login first; Postman stores the cookie and sends it on later `/api` requests.

## Project layout

```
server/
  prisma/            schema.prisma + migrations (incl. hand-written CHECK and trigger SQL)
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
| Timezone rule | `workDate` = date in the **project's home timezone**. The API accepts either `workDate` (the grid sends the project date) or `startedAt` (wall-clock, no offset) + `timezone` (client IANA zone), which the server converts | One rule for billing, consistent month boundaries |
| One entry per cell | Unique `(userId, taskId, workDate)`; a duplicate returns **409** and the UI edits the existing entry | The weekly grid has exactly one cell per task per day |
| Who logs to which project | A contributor can log only to projects run by **their own manager**; anything else returns 404 | Matches the approval chain; no separate assignment table needed |
| Day total over 24 h | **Hard 400**. Saves for the same user+day are serialised with a Postgres advisory lock, so concurrent saves can't slip past the check | A 24 h cap per entry alone still allows 13 h + 13 h |
| Rollups | **Computed on read**: one SQL `GROUP BY` per request, nothing stored | Always correct, nothing to keep in sync. A stored rollup would need updating on every entry write and could drift; computed on read, a locked month's totals can't change because its rows can't. Measured at 274k entries: 20–80 ms (see Phase 5) |
| Hours storage | `Decimal(5,2)`, 0.25 h increments | Avoids float rounding in invoices |
| Week definition | Monday to Sunday, in the project timezone | Simple, documented |
| Audit log | Append-only `AuditLog` (actor, action, entity, before/after JSON, timestamp), written in the same transaction as the change | Evidence for invoice disputes |
| What a "week" contains | The user's entries whose `workDate` falls Mon–Sun (dates are already in each project's timezone). Membership is derived from `(userId, workDate)`; `TimeEntry.submissionId` is **not** maintained | Submitting never writes to `TimeEntry`, so it can't collide with the Phase 4 lock trigger on weeks that straddle a locked month |
| Reopening an approved week | The manager **rejects** it (reason required); `APPROVED → REJECTED` | One action covers "send back" and "reopen", and it's audited with the reason |
| Rejected week | Stays `REJECTED` while the contributor edits (the reason stays visible); resubmitting clears the reason (history stays in the audit log) | The contributor sees why until they act on it |
| Empty week | Submitting a week with no entries → **400** | Nothing to approve |
| Submit/edit races | Entry writes and submit/approve/reject take the same per-user-week advisory lock | An edit can never land "between" a submit/approve and its status check |
| JWT storage | **`httpOnly; Secure; SameSite=Strict` cookie** set by the server at login and cleared at logout. Never localStorage. The client keeps only the user profile (from `/api/auth/me`) in Pinia | localStorage is readable by any XSS. An httpOnly cookie isn't, and SameSite=Strict plus an Origin check on writes blocks CSRF for this same-origin app (changed from the original plan for security) |
| Lock scope and month mapping | A lock covers one calendar month for **all projects**. `workDate` is already the project-local date, so the trigger checks `date_trunc('month', workDate)` directly, with no timezone math in SQL. An UPDATE checks both the OLD and the NEW month, so an entry can't be moved out of (or into) a locked month | Keeps the trigger simple; the timezone rule is applied once, when `workDate` is computed |
| One active lock per month | A `BEFORE INSERT` trigger on `LockedPeriod` rejects a second row for the same month while one has `unlockedAt IS NULL` (→ **409**) | A partial unique index would be cleaner, but Prisma 6 drops indexes it can't model (see `.claude/rules/database.md`). Triggers are safe |
| Lock vs in-flight edit (race) | Locking takes `pg_advisory_xact_lock(month)` (exclusive); the `enforce_period_lock` trigger takes `pg_advisory_xact_lock_shared(month)` before it checks `LockedPeriod`. A lock waits for in-flight entry writes to commit; any write that starts afterwards sees the lock and fails | No entry can ever be committed after its own month's lock. Tested with two concurrent transactions |
| `TRUNCATE` | Always refused on `TimeEntry`, `LockedPeriod` and `AuditLog` by statement-level triggers (`TRUNCATE_FORBIDDEN`) | `TRUNCATE` skips row triggers, so it would otherwise erase locked entries, every lock, or the audit trail |
| Two changes to one entry at once | Update and delete lock the entry's row (`SELECT … FOR UPDATE`) before reading it; the second waits and then works on the committed row | The second change can't undo the first, or check the wrong week |
| Unlock and relock (stretch) | Unlock sets `unlockedAt`, `unlockedById` and `unlockReason` (3–500 chars) on the lock row; a CHECK keeps all three null or all set. Relocking inserts a **new** row and writes a `RELOCK` audit event that references the previous lock | Lock rows are never reused, so the history of locks, unlocks and relocks stays visible and distinguishable from the original lock |
| Lock vs submissions | Submit, approve and reject never write `TimeEntry`, so they still work on weeks that overlap a locked month. Locking is allowed even when that month has unapproved (DRAFT/SUBMITTED/REJECTED) weeks; the lock response and the Finance screen list those weeks as a warning. On a rejected week, the contributor can only change days outside the locked month | Finance decides when to lock; the system never blocks invoicing because of a late approval, but it shows what is still pending |

### Time entry API (Phase 2)

All routes need the auth cookie; `/entries` is contributor-only and always scoped to the caller.

| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/projects` | Projects + tasks the caller may use (contributor: their manager's projects) |
| GET | `/api/entries?from=YYYY-MM-DD&to=YYYY-MM-DD` | Range required, at most 93 days. Returns `{ entries, lockedMonths }`; `lockedMonths` (`["2026-10"]`) lets the grid show locked days read-only |
| GET | `/api/entries/:id` | 404 if it isn't yours |
| POST | `/api/entries` | `{ projectId, taskId, hours, billable, note?, workDate }` or `{ …, startedAt: "2026-11-18T06:00", timezone: "Asia/Kolkata" }`. Returns `201 { entry, warnings[] }` |
| PATCH | `/api/entries/:id` | Any subset of the fields above (changing project requires `taskId`). Returns `{ entry, warnings[] }` |
| DELETE | `/api/entries/:id` | 204 |

Warnings (`DAY_OVER_12H`, `WEEK_OVER_60H`) never block a save. Rejections: hours outside (0, 24] or not in 0.25 steps, an impossible date (`2026-02-30`), unknown fields, a day total over 24 h → **400**; unknown or other-team project → **404**; task from another project → **400**; same task and day twice → **409**.

### Demo 3 script (Fri Nov 13)

1. Sign in as `asha@example.com` and open **My timesheet**. Press **‹ Prev** to reach the week of Oct 19 (seeded), then go to the current week and log a few days with **Add a row** and the cells.
2. Log 13 h on one day: the yellow "Check your hours" banner appears and the day total turns amber.
3. In Postman, `POST /api/auth/login` as Asha (Postman keeps the cookie), then `POST /api/entries` with:
   - `"hours": -2` → 400 `hours: Hours must be more than 0`
   - a random UUID as `projectId` → 404 `Project not found`
   - `"workDate": "2026-02-30"` → 400 `workDate: Not a real calendar date`
4. Copy one of Asha's entry IDs, log in as `dev@example.com`, and `GET /api/entries/<id>` → **404**.
5. Optional (timezone question): `POST` with `"startedAt": "2026-11-18T06:00", "timezone": "Asia/Kolkata"` on Atlas (New York) → `workDate: "2026-11-17"`.

### Weekly submit & approval API (Phase 3)

```
(none|DRAFT|REJECTED) --submit--> SUBMITTED --approve--> APPROVED
SUBMITTED | APPROVED --reject(reason)--> REJECTED --submit--> SUBMITTED
SUBMITTED --any entry create/edit/delete--> DRAFT   (audited as ENTRY_EDIT_AFTER_SUBMIT)
APPROVED  --any entry create/edit/delete--> 409     (nothing changes)
```

| Method | Route | Who | Notes |
|--------|-------|-----|-------|
| GET | `/api/submissions/week?weekStart=YYYY-MM-DD` | Contributor | Status of my week; a never-submitted week is `{ id: null, status: "DRAFT" }` |
| POST | `/api/submissions` | Contributor | `{ weekStart }` (must be a Monday). 400 if the week has no hours, 409 if already submitted/approved |
| GET | `/api/submissions?status=SUBMITTED&limit=50` | Manager | Direct reports' weeks with `totalHours`/`billableHours` (one SQL aggregate). `status`: SUBMITTED (default) / APPROVED / REJECTED; `limit` ≤ 100 |
| GET | `/api/submissions/:id` | Owner or owner's manager | `{ submission, entries[], audit[], lockedMonths[] }`; anyone else gets 404. `lockedMonths` (Phase 4) lets the review warn before sending back a week the contributor can't fully change |
| POST | `/api/submissions/:id/approve` | Manager | Only from SUBMITTED (else 409). Another team's manager → 403 |
| POST | `/api/submissions/:id/reject` | Manager | `{ reason }` (3–500 chars). From SUBMITTED or APPROVED (else 409) |

Every transition writes an `AuditLog` row in the same transaction. `ENTRY_EDIT_AFTER_SUBMIT` rows store the entry before and after the change. A CHECK constraint makes impossible states (e.g. APPROVED without a decider, REJECTED without a reason) fail in the database too.

### Demo 4 script (Tue Nov 17)

1. Sign in as `gita@example.com`, log a few hours this week, press **Submit week**. The badge turns *Submitted*.
2. Edit one cell: the week goes back to *Draft* with a notice. Submit again.
3. Sign in as `manager.a@example.com` → **Approvals** shows Gita's week with totals. **Review** shows the grid and the history (Submitted → Edited after submit → Submitted). Approve it.
4. Back as Gita: the week is *Approved* and read-only. In Postman, `PATCH /api/entries/<id>` → **409**.
5. As `manager.b@example.com`, `POST /api/submissions/<id>/approve` → **403**; `GET /api/submissions/<id>` → **404**.
6. As manager A, **Reopen (reject)…** with a reason. Gita sees the reason, fixes the entry, and presses **Resubmit week**.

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
| Database | Native `uuid` keys; CHECK constraints (hours 0–24 in 0.25 steps, Monday week starts, whole-month locks, lowercase emails); composite FK so an entry's task always belongs to its project; append-only `AuditLog` trigger; FK indexes; one entry per user/task/day |
| Submissions | Manager actions check `managerId` (403), reads scoped in the query (404); per-user-week advisory lock shared with entry writes; status re-read under the lock; state CHECK constraint; audit row in the same transaction; team list is one bounded aggregate query |
| Period lock | `enforce_period_lock` trigger on every `TimeEntry` INSERT/UPDATE/DELETE (old and new month); shared/exclusive month advisory lock so a lock never misses an in-flight write; one active lock per month and immutable lock history enforced by trigger; Finance-only routes; `LOCK`/`UNLOCK`/`RELOCK` audited in the same transaction |
| Entries | Ownership checked inside every query (404 for others' IDs); strict Zod (unknown fields rejected, so no `userId` injection); per-user/day advisory lock for the 24 h rule; bounded list ranges (≤ 93 days); day/week totals in one indexed SQL aggregate; client fetches only the visible week and cancels stale requests |
| Process | Request/header/keep-alive timeouts, graceful shutdown with a drain deadline, crash on unhandled rejections |
| Containers | Non-root server and nginx, multi-stage images with prod deps only, healthchecks, `no-new-privileges`, Postgres and API bound to 127.0.0.1 |
| Client delivery | nginx CSP + security headers, gzip, immutable caching for hashed assets, lazy-loaded routes, Axios 15s timeout |

---

## Phase status

- [x] **Phase 0** – Setup and skeleton (Demo Wed Nov 4)
- [x] **Phase 1** – Schema, seed, auth (Demo Fri Nov 6)
- [x] **Phase 2** – Time entries (Demo Fri Nov 13)
- [x] **Phase 3** – Weekly submit, approval, audit (Demo Tue Nov 17)
- [x] **Phase 4** – Period lock (Thu Nov 19)
- [x] **Phase 5** – Rollups and budget report (Mon Nov 23)
- [ ] Phase 6 – Hardening, tests, docs (Final: Wed Nov 25): checks done, fresh-clone `docker compose up` still to verify

### Phase 4 – Period lock (Thu Nov 19)

**Schema / migrations**
- Add `unlockedById` (FK + index) and `unlockReason` to `LockedPeriod`, a CHECK so the unlock fields are all null or all set, and `RELOCK` to `AuditAction`.
- Hand-written SQL migration: the `enforce_period_lock` trigger on `TimeEntry` (`BEFORE INSERT OR UPDATE OR DELETE`, shared advisory lock per month, raises `PERIOD_LOCKED` with a fixed SQLSTATE) and the one-active-lock-per-month trigger on `LockedPeriod`.
- Fix the stale "partial unique index" comment at the top of `schema.prisma`.

**API** (Finance only; other roles get 403)

| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/locks?year=YYYY` | Locks for that year, including unlocked ones (`active: false`), oldest first per month |
| GET | `/api/locks/pending?month=YYYY-MM` | Preview before locking: `{ pendingWeeks[], pendingTotal }`, weeks with hours in the month that aren't APPROVED (≤ 100 listed) |
| POST | `/api/locks` | `{ month: "YYYY-MM" }`. 201 `{ lock, pendingWeeks[], pendingTotal }`; 409 if already locked. Writes a `LOCK` (or `RELOCK`) audit row |
| POST | `/api/locks/:id/unlock` | Stretch. `{ reason }` (3–500 chars). 409 if already unlocked. Writes an `UNLOCK` audit row |

Contributors don't call these; `GET /api/entries` returns `lockedMonths` for the visible range instead.

- Entry service: app-level pre-check returns a friendly **423** ("October 2026 is locked for invoicing…") before the write; the error handler maps the trigger's `PERIOD_LOCKED` to 423 too.
- Client: Finance "Period locks" screen (year view, lock with a pending-weeks preview, unlock with a reason, history of unlocks); locked days are read-only in the weekly grid with a "Locked" badge.

**As built**
- Trigger errors carry fixed SQLSTATEs: `PL423` `PERIOD_LOCKED`, `PL409` `PERIOD_ALREADY_LOCKED`, `PL400` `LOCK_HISTORY_IMMUTABLE`.
- `LockedPeriod` rows are history: a trigger blocks DELETE, any edit other than the one-time unlock, and a second unlock.
- The month advisory key is `(hashtext('period_lock'), year*12 + month-1)`, separate from the per-user day/week keys.
- `TimeEntry(workDate)` index added for month-wide scans (pending weeks now, monthly rollups in Phase 5).

**Tests** (`tests/locks.test.ts`, never skipped)
- Create, edit, delete, and moving an entry out of a locked month through the API → all **423**.
- The same three through raw SQL (`$executeRaw`, bypassing the service) → `PERIOD_LOCKED`.
- Contributor or manager calling the lock routes → 403; a second lock on the same month → 409.
- Race: an entry write held open in one transaction while another locks the month → the lock waits, and no entry is committed after the lock.
- Unlock → writes succeed; relock → new row + `RELOCK` audit event.

**Demo 5 script (walkthrough Q1)**
1. As `finance@example.com`, lock October 2026. The response lists any weeks still pending.
2. As Asha in Postman: `POST`, `PATCH` and `DELETE` on an October entry → **423 Period locked**.
3. In `psql`, `UPDATE "TimeEntry" SET hours = 1 WHERE ...` on an October row → `ERROR: PERIOD_LOCKED`. The lock holds even without the API.
4. Show the `LOCK` row in `AuditLog`.

### Phase 5 – Rollups and budget report (Mon Nov 23)

All computed on read with one SQL `GROUP BY` each (see Design decisions). Managers see only their own projects; Finance sees all projects; contributors get 403.

| Method | Route | Notes |
|--------|-------|-------|
| GET | `/api/reports/rollup?groupBy=project&from=2026-10&to=2026-10` | `{ groupBy, from, to, rows[], totals, truncated }`. Each row has its keys (`userId/userName`, `projectId/projectName`, `month`) plus `totalHours`, `billableHours`, `nonBillableHours`. `groupBy` is one or more of `person`, `project`, `month`, comma-separated (e.g. `project,month`), mapped to SQL through a fixed whitelist. Range ≤ 36 months; at most 1,000 rows (`truncated: true` beyond that; `totals` always covers everything) |
| GET | `/api/reports/budget?asOf=2026-10` | `{ asOf, projects[], truncated }`. Per project: `budgetHours`, `loggedHours`, `billableHours`, `nonBillableHours`, `remainingHours`, `percentUsed`, `overBudget`. Budget is the project's lifetime allocation, so hours count from the first entry; `asOf` stops at the end of that month, omit it for all hours so far. Projects with no hours show 0 |

Months are calendar months of `workDate`, i.e. in each project's timezone (the same rule as the lock).

- Client: **Reports** page for managers and finance: the budget table (over-budget rows in red, usage bars) and a totals table with group-by and month-range filters (debounced 300 ms, stale requests cancelled).
- Tests (`reports.test.ts`): exact totals against the October 2026 seed (by project, person, month, project × month, and the budget report with Delta at 150 %), 403 for contributors, managers see only their own projects, and 400 for bad `groupBy`, months, ranges and unknown params.

**Performance.** Checked with `EXPLAIN ANALYZE` against 274k entries (300 contributors, 44 projects, Jan 2025 – Sep 2026), loaded inside a transaction that was rolled back:

| Query | Plan | Time |
|-------|------|-----:|
| Finance, by person, one month | Bitmap index scan on `TimeEntry(workDate)` | 21 ms |
| Manager, project × month, 12 months (7 % of rows) | Parallel seq scan; Postgres prefers it over the index at this share of the table | 71 ms |
| Budget, all projects, all time (original: join, then group) | Every entry joined to Project and User, then grouped | 387 ms |
| Budget, all projects, all time (**shipped**: group TimeEntry by project first, then join) | One parallel pass over TimeEntry, 44 groups joined | 77 ms |

Aggregating before joining cut the budget report 5×, so that version ships. Rewriting the manager scope as a join instead of `IN (…)` was slower (105 ms), so the rollup keeps `IN`. No new index was needed. An all-time budget has to read every entry, so its time grows with the table; if that ever matters, a materialized view of locked months is the next step (locked months can't change, so it never goes stale).

### Phase 6 – Hardening, tests, docs (Final: Wed Nov 25)

- [x] Typecheck, `npm test` (259 tests), `npm run build` in both packages, `npm audit --omit=dev` (no new advisories from our dependencies; see Known notes).
- [x] Report query plans at 274k entries (above).
- [ ] A fresh `docker compose up --build` from a clean clone.
- Optional (spec §8, not started): a standalone two-year seed script and `docs/perf.md`.

## Test plan (spec §6 → automated tests)

| Spec check | Test file | Status |
|------------|-----------|--------|
| Bad input rejected before business logic (negative hours, unknown project/task, `2026-02-30`) | `entries.test.ts` › *rejects bad input with 400 and writes nothing* | ✅ |
| No anonymous path | `auth.test.ts` › *no anonymous access* (every new route is added here) | ✅ |
| Contributor can't read or change another user's entry by ID | `entries.test.ts` › *another contributor's entry* | ✅ |
| Manager can only approve and view their own reports' weeks | `submissions.test.ts` › *manager review* | ✅ |
| Submit, approve and reject leave an audit trace | `submissions.test.ts` | ✅ |
| Database rejects impossible states | `dbConstraints.test.ts` | ✅ |
| Timezone rule (IST → New York lands on the previous day) | `time.test.ts` | ✅ |
| **Lock: create, edit and delete through the API all rejected** | `locks.test.ts` › *through the API* | ✅ |
| **Lock: same writes via raw SQL fail in the database** | `locks.test.ts` › *through raw SQL* | ✅ |
| `TRUNCATE` refused on entries, locks and the audit log | `locks.test.ts`, `dbConstraints.test.ts` | ✅ |
| Simultaneous changes to one entry don't undo each other | `entries.test.ts` › *simultaneous changes to one entry* | ✅ |
| Lock and unlock leave an audit trace | `locks.test.ts` | ✅ |
| Lock vs in-flight edit never leaves an entry after its lock | `locks.test.ts` › *race* | ✅ |
| Rollups and budget report are correct and role-scoped | `reports.test.ts` | ✅ |
| Rollups and budget report stay fast at years of data (no summing in Node) | One SQL aggregate each; `EXPLAIN ANALYZE` at 274k entries in Phase 5 above | ✅ |
| `docker compose up` with only `.env` | Manual check from a clean clone | Phase 6 |

## Known notes

- `npm audit` in `server/` reports high-severity advisories in `deepmerge-ts` and `effect`, both pulled in by the Prisma 6 CLI (`@prisma/config`). The only fix is Prisma 7, which is a breaking upgrade (driver adapters, new generator). It affects the migration CLI, not request handling, so we stay on Prisma 6 for this POC.
