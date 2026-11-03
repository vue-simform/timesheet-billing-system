# Timesheets & Project Billing POC

Vue 3 + Express 5 (TypeScript) + PostgreSQL 16 + Prisma 6 + Zod 4 + JWT. Due Wed Nov 25, 2026. The plan and design decisions are in [README.md](README.md).

## Non-negotiables
- **The period lock is the core feature.** It's enforced by the Postgres trigger `enforce_period_lock` on `TimeEntry`; the app-level check only produces a friendly 423. Never weaken, bypass, or delete the trigger or its tests.
- Security and performance best practices apply to every change. Detailed rules live in `.claude/rules/` and load automatically by path:
  - [security.md](.claude/rules/security.md): all code
  - [api-server.md](.claude/rules/api-server.md): `server/src/**`
  - [database.md](.claude/rules/database.md): Prisma schema, migrations, services
  - [performance.md](.claude/rules/performance.md): all code
  - [client-vue.md](.claude/rules/client-vue.md): `client/**`
  - [testing.md](.claude/rules/testing.md): `server/tests/**`
  - [docker.md](.claude/rules/docker.md): Dockerfiles, compose, nginx
- If a rule conflicts with the plan PDF, flag it to the user rather than silently picking one.

## Commands
| Task | Command |
|------|---------|
| Full stack | `docker compose up --build` (app on :8080, API on :4000) |
| DB only | `docker compose up -d db` |
| Server dev | `cd server && npm run dev` |
| Client dev | `cd client && npm run dev` (proxies `/api` to :4000) |
| Tests | `cd server && npm test` |
| Typecheck | `cd server && npm run typecheck` · `cd client && npm run typecheck` |
| New migration | `cd server && npm run prisma:migrate -- --name <name>` |
| Raw-SQL migration (triggers) | `npm run prisma:migrate -- --create-only --name <name>`, then edit the SQL |

## Done means
Typecheck passes, `npm test` passes, `npm run build` passes in both packages, and `npm audit --omit=dev` shows no new advisories (the known Prisma 6 CLI `deepmerge-ts` item is documented in the README).
