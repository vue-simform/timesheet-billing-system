---
paths:
  - "server/prisma/**"
  - "server/src/services/**"
  - "server/src/lib/prisma.ts"
---

# Database / Prisma rules

## Schema
- Money-like quantities use `Decimal` (`hours` = `Decimal(5,2)`, `budgetHours` = `Decimal(10,2)`), never `Float`. Sum hours in SQL, not in JS.
- Dates without a time (`workDate`, `weekStart`, `periodStart/End`) use `@db.Date`.
- Every foreign key has a `@relation` and an index. Every column used in a frequent `WHERE`/`ORDER BY`/`GROUP BY` is covered by an index, and composite index order follows the query (equality columns first, then range).
- Add DB-level constraints for invariants where possible (`@@unique([userId, weekStart])`, `CHECK (hours > 0 AND hours <= 24)` in a raw migration).

## Migrations
- Never edit a migration that has already been applied/committed. Add a new one.
- Triggers, CHECK constraints and partial indexes go in hand-written SQL via `--create-only`.
- `prisma migrate deploy` is the only way migrations run in Docker. Never use `db push` outside throwaway experiments.

## Queries
- Use `select` to fetch only the fields you need. Never select `passwordHash` outside the auth service.
- **No N+1:** use `include`/`select` relations or one `IN (...)` query, never a query inside a loop.
- Multi-row writes use `createMany` in batches (≈ 1,000 rows).
- Any operation that writes more than one row/table (submit, approve, lock, edit-after-submit) runs in `prisma.$transaction(async (tx) => ...)`, and the audit row is written with the same `tx`.
- Keep transactions short: no HTTP calls or heavy computation inside them.
- Raw SQL only through tagged templates (`$queryRaw\`...\``). Cast `SUM(numeric)` results explicitly and convert `Decimal`/`bigint` before JSON.
- Use the single shared client in `lib/prisma.ts` and never create another `PrismaClient`. Pool size is set by `connection_limit` in `DATABASE_URL`.

## Reports
- Rollups are computed on read with `GROUP BY` on indexed columns. Run `EXPLAIN ANALYZE` on every report query against the 2-year seed, and record it in `docs/perf.md`. A seq scan on `TimeEntry` is a bug to fix with an index.
