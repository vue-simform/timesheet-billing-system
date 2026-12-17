---
paths:
  - "server/src/**"
---

# Express API rules

## Layering (keep it strict)
- `routes/`: URL + middleware chain only (`requireAuth`, `requireRole`, validation) → controller.
- `controllers/`: read the validated input, call one service, shape the HTTP response. No Prisma calls, no business rules.
- `services/`: business rules, authorization-by-query, transactions, Prisma. They take plain typed arguments (`userId`, parsed DTOs), never `req`/`res`.
- `validators/`: Zod schemas, one file per resource (`entry.validators.ts`). Export inferred types with `z.infer`.
- `middleware/`: cross-cutting concerns only.
- Errors: `throw HttpError.notFound()` and friends. Express 5 forwards async errors to `errorHandler`, so no try/catch-to-`next` boilerplate.

## Naming
- Files: `<resource>.routes.ts`, `<resource>.controller.ts`, `<resource>.service.ts`, `<resource>.validators.ts`.
- Mount every router in `routes/index.ts` under `/api/<resource>`.

## Requests and responses
- JSON body limit is 100kb (`app.ts`). Don't raise it without a reason.
- List endpoints are always bounded: either a required date range with a maximum span (e.g. ≤ 93 days for entries) or `limit` (default 50, max 100) + cursor/offset.
- Return consistent shapes: `{ data }` for success (plus `warnings[]` where the spec asks), `{ error: { code, message, details? } }` for failures.
- Use correct status codes: 201 for create, 204 for delete with no body.

## Time entries
- Every write to `TimeEntry` goes through `services/entry.service.ts`, inside a transaction that (for an update or delete) first loads the entry with `lockMyEntry(tx, userId, id)`, then calls `lockUserDays(tx, userId, dates)` and then `assertEditable(tx, userId, dates)` with **every** date the write touches (old and new).
- Phase 3 (approved week → 409, submitted week → DRAFT + audit) and Phase 4 (locked period → 423) are added inside `assertEditable`, not in controllers.
- Contributor project access comes only from `projectScope(user)` in `services/project.service.ts`. Reuse it; never re-derive scope.

## Period lock
- The entry service pre-checks **both** the old and new `workDate` against active `LockedPeriod` rows and throws `HttpError.locked()`. The DB trigger remains the real guard, and `errorHandler` maps `PERIOD_LOCKED` to 423.
- `POST /api/locks` runs in one transaction that starts with `LOCK TABLE "LockedPeriod" IN SHARE ROW EXCLUSIVE MODE`.

## Timezones
- All date math goes through one helper module (`utils/time.ts`) with unit tests. `workDate` is the date in the **project's** IANA timezone. Never use the server's local timezone (`new Date().getDate()` etc.).
