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
- Triggers and CHECK constraints go in hand-written SQL via `--create-only` (in their own migration folder, so generated SQL stays untouched).
- `prisma migrate deploy` is the only way migrations run in Docker. Never use `db push` outside throwaway experiments.
- Prisma 6 drops indexes it doesn't know about, so **no partial or expression indexes** in hand-written SQL. CHECK constraints and triggers are safe. After any schema change, `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma` must report "No difference detected".
- `migrate dev` can stop for an interactive prompt (e.g. a new unique index). Generate SQL instead with `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, then save it as a new migration. **Migration files must be UTF-8 without a BOM**: Postgres fails on the BOM that Windows PowerShell 5 `Set-Content`/`Out-File` adds.
- Raw SQL against `uuid`/`date` columns needs explicit casts: `${id}::uuid`, `${date}::date`.
- Tests never run `prisma migrate reset`. The test DB is prepared by dropping its `public` schema, then `migrate deploy` + seed (`tests/globalSetup.ts`). `TRUNCATE` is refused by the `forbid_truncate` triggers; never disable them, and only databases named `*_test` are allowed.

## Queries
- Use `select` to fetch only the fields you need. Never select `passwordHash` outside the auth service.
- **No N+1:** use `include`/`select` relations or one `IN (...)` query, never a query inside a loop.
- Multi-row writes use `createMany` in batches (≈ 1,000 rows).
- Any operation that writes more than one row/table (submit, approve, lock, edit-after-submit) runs in `prisma.$transaction(async (tx) => ...)`, and the audit row is written with the same `tx`.
- Keep transactions short: no HTTP calls or heavy computation inside them.
- Raw SQL only through tagged templates (`$queryRaw\`...\``). Cast `SUM(numeric)` results explicitly and convert `Decimal`/`bigint` before JSON.
- App code uses the single shared client in `lib/prisma.ts` and never creates another `PrismaClient` (separate processes like `scripts/seed.ts` and `tests/globalSetup.ts` own their own). Pool size is set by `connection_limit` in `DATABASE_URL`.

## Reports
- Rollups are computed on read with `GROUP BY` on indexed columns. Run `EXPLAIN ANALYZE` on every report query against the 2-year seed, and record it in `docs/perf.md`. A seq scan on `TimeEntry` is a bug to fix with an index.
