---
paths:
  - "**/*"
---

# Security rules

## Secrets and config
- Secrets come only from env vars validated in `server/src/config/env.ts`. Never hard-code secrets, never commit `.env`, never put secrets in `VITE_*` vars (they ship to the browser).
- `JWT_SECRET` must be ≥ 32 random chars (`openssl rand -hex 32`).
- Add every new env var to `env.ts` (Zod-validated, with a safe default where one exists) **and** to `.env.example`.

## Authentication (Phase 1+)
- Hash passwords with bcrypt, cost **12**. Never log, return, or store plaintext passwords.
- Login failures always return the same generic `401 Invalid email or password`. When the email doesn't exist, still run `bcrypt.compare` against a dummy hash so response time doesn't reveal which emails exist.
- Apply `loginLimiter` from `middleware/rateLimit.ts` to `POST /api/auth/login`.
- JWT: sign with HS256, verify with `algorithms: ['HS256']` pinned, set `expiresIn` from `JWT_TTL_MINUTES`. The payload is only `{ sub: userId, role }`, with no PII.
- **The JWT is never stored in localStorage or sessionStorage, and never returned in a response body.** Login sets it with `res.cookie(AUTH_COOKIE, token, authCookieOptions)` from `utils/authCookie.ts` (`httpOnly`, `Secure`, `SameSite=Strict`, `path=/api`). `POST /api/auth/logout` clears it with `clearAuthCookieOptions`.
- `requireAuth` reads the token only from `req.cookies[AUTH_COOKIE]`, not from an `Authorization` header or the query string. It returns 401 for missing, malformed, expired or wrongly signed tokens, with no detail about which one.
- CSRF: `SameSite=Strict` plus `middleware/originCheck.ts` (cross-origin writes get 403). Never relax `sameSite`, and never add `*` to `CORS_ORIGINS` (credentialed CORS).
- API testing in Postman: call login and Postman stores the cookie automatically. Never add a "token in body" shortcut for convenience.

## Authorization
- Every route except `POST /api/auth/login`, `POST /api/auth/logout` (must work with an expired cookie) and `GET /api/health` uses `requireAuth`. Add each new protected route to the "no anonymous access" list in `tests/auth.test.ts`. Role-gated routes add `requireRole(...)`.
- **Ownership goes in the query**, not after it: `findFirst({ where: { id, userId: req.user.id } })` and return **404** when missing, so other users' IDs aren't leaked.
- Manager actions check the target user's `managerId === req.user.id` (403 otherwise). Manager report queries are scoped to the manager's own projects.
- Never trust IDs, roles, or `userId` from the request body. Identity comes only from `req.user`.

## Input handling
- Validate every `body`, `query` and `params` with Zod before it reaches a service. Use `.strict()` on object schemas so unknown keys are rejected.
- IDs use `z.uuid()`. Dates use a real-calendar-date check (reject `2026-02-30`). Numbers have explicit min/max.
- **No mass assignment:** never pass `req.body` (or a spread of it) to Prisma. Build the data object field by field from the parsed schema.
- Raw SQL only via Prisma tagged templates (`$queryRaw\`...\``, `Prisma.sql`). **Never** use `$queryRawUnsafe` or `$executeRawUnsafe` with user input. Dynamic identifiers (e.g. `groupBy` columns) come from a fixed whitelist map, never from string concatenation.

## Output and errors
- Never return `passwordHash`. Use explicit `select` for user objects.
- Errors go through `HttpError` and the global `errorHandler`. Responses never contain stack traces, SQL, Prisma messages, or internal IDs beyond `requestId`.
- Status contract: 400 validation · 401 unauthenticated · 403 forbidden · 404 not found / not yours · 409 conflict · 413 too large · 423 locked · 429 rate limited · 500 unexpected.

## Logging
- Use `req.log` (pino-http) inside handlers and `logger` elsewhere. Never `console.log` in server code.
- Never log passwords, tokens, auth headers, or full request bodies. Redaction is configured in `lib/logger.ts`; extend it when adding sensitive fields.

## Audit
- Submit, approve, reject, lock, unlock and edit-after-submit write an `AuditLog` row **inside the same transaction** as the change, via `auditService.log(tx, ...)`.
- Audit rows are append-only: no update or delete endpoints, ever.

## Dependencies
- Install with an exact lockfile (`npm ci` in Docker). Run `npm audit --omit=dev` before each demo, and justify each new dependency in the commit message.
