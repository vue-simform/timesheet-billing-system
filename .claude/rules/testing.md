---
paths:
  - "server/tests/**"
  - "server/src/**"
---

# Testing rules

- Stack: Vitest + Supertest against `createApp()`; no listening port needed. Env defaults are in `tests/setup.ts`.
- Unit tests may mock `lib/prisma`. Integration tests (Phase 2+) run against a **separate test database** that is reset per run, never the dev database.
- **Every new endpoint ships with tests for:** the happy path, 401 without a token, 403 for the wrong role/manager, 404 for another user's resource, and 400 for invalid input.
- Plan §6 checks must each have at least one automated test (see the README test plan). The **lock tests** (create/edit/delete/move-out return 423, plus the raw-SQL bypass raising `PERIOD_LOCKED`) are never skipped, weakened, or deleted.
- Timezone helper: unit test month/week boundaries and the IST→New York example (06:00 Nov 18 IST lands on Nov 17).
- Rollup tests compare against known seeded totals for an exact match.
- Tests must be deterministic: fixed dates, no reliance on "now" or the machine's timezone, and no order dependence between files.
- Name tests by behaviour: `it('returns 404 when contributor B reads A\'s entry')`.
