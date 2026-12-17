---
paths:
  - "server/tests/**"
  - "server/src/**"
---

# Testing rules

- Stack: Vitest + Supertest against `createApp()`; no listening port needed. Env defaults are in `tests/setup.ts`.
- Unit tests may mock `lib/prisma`. Integration tests run against the **separate `<db>_test` database** (see `tests/testDb.ts`), prepared once per run by `tests/globalSetup.ts` (drop schema → migrate deploy → deterministic seed). Postgres must be up: `docker compose up -d db`.
- Use `loginAs(app, USERS.x)` from `tests/helpers.ts` to get a Cookie header; never sign tokens by hand except in tests that check forged or expired tokens.
- Tests that mutate seed data must undo it or create their own rows, because other files share the seeded database.
- **Every new endpoint ships with tests for:** the happy path, 401 without a token, 403 for the wrong role/manager, 404 for another user's resource, and 400 for invalid input.
- Plan §6 checks must each have at least one automated test (see the README test plan). The **lock tests** (create/edit/delete/move-out return 423, plus the raw-SQL bypass raising `PERIOD_LOCKED`) are never skipped, weakened, or deleted.
- Timezone helper: unit test month/week boundaries and the IST→New York example (06:00 Nov 18 IST lands on Nov 17).
- Rollup tests compare against known seeded totals for an exact match.
- Tests must be deterministic: fixed dates, no reliance on "now" or the machine's timezone, and no order dependence between files.
- Name tests by behaviour: `it('returns 404 when contributor B reads A\'s entry')`.
