---
paths:
  - "**/*"
---

# Performance rules

## Server
- Do the heavy lifting in Postgres (aggregation, filtering, sorting). Never load a large table into Node to sum or filter it.
- Bound every list query (date range or `limit` ≤ 100). Nothing returns an unbounded result set.
- Plausibility checks (day/week totals) are one `SUM` query each, not a fetch-all.
- Slow queries (≥ `SLOW_QUERY_MS`, default 200 ms) are logged by `lib/prisma.ts`. Treat a slow-query warning in dev as a bug.
- Don't add in-memory caches for mutable data. Locked months are the only safe cache candidate (stretch: materialized view).
- Don't block the event loop: no sync crypto/fs in request paths (`bcrypt.hash`/`compare`, not the `*Sync` variants).
- Server timeouts are set in `server.ts` (request 30s; keep-alive 65s > nginx's). Don't remove them.

## Client
- Every route component is lazy-loaded: `component: () => import('@/views/X.vue')`.
- Fetch per visible week/month, not all data. Cancel stale requests (`AbortController`) when the user navigates weeks quickly.
- Debounce filter inputs on report pages (≈ 300 ms).
- Use `computed` for derived grid totals instead of recalculating in templates. Key `v-for` lists with stable IDs, never the index.
- Avoid heavy UI/date libraries in the client bundle; keep it small (currently ~60 kB gzip).

## Delivery
- nginx serves `/assets/*` with `immutable` 1-year caching and `index.html` with `no-cache`, and gzips text responses. Keep this when editing `client/nginx.conf`.
