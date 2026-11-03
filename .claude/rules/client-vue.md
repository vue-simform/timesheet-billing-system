---
paths:
  - "client/**"
---

# Vue client rules

## Structure
- `api/`: the single Axios instance (`http.ts`) plus one module per resource (`entries.api.ts`). Components never call Axios directly.
- `stores/`: Pinia setup-style stores (`defineStore('x', () => {...})`), one per domain.
- `views/`: routed pages, lazy-loaded. `components/`: reusable pieces. `layouts/`: shells.
- Use `<script setup lang="ts">` everywhere, with typed props/emits. No `any`.

## Security
- **Never use `v-html`** with any data that came from the API or a user. Use text interpolation, which Vue escapes.
- No secrets in client code or `VITE_*` env vars.
- The CSP in `security-headers.conf` disallows inline scripts and styles from HTML. Don't add inline `<script>` blocks or `style="..."` attributes in `index.html`; `:style` bindings are fine.
- Route guards are UX only. The server enforces every permission, and the client never hides a check the server doesn't also make.
- On a 401 response, clear auth state and redirect to `/login`. On a 403, show a "not allowed" message rather than retrying.
- **The client never sees, stores, or sends the JWT itself.** The browser sends the httpOnly cookie automatically (`withCredentials: true` on the Axios instance). Never put a token in localStorage, sessionStorage, Pinia, or an `Authorization` header.
- The auth store holds only the user profile (`id, name, role`) from `GET /api/auth/me`. On app start, call `/auth/me` to restore the session. A 401 means logged out.
- Logout calls `POST /api/auth/logout` (the server clears the cookie), then resets stores and routes to `/login`.

## UX contract with the API
- Show `warnings[]` from entry saves in a banner (warn, don't block).
- Map 423 to "This period is locked", 409 to "Week already approved", and 429 to "Too many requests". Show `requestId` on 500s.
- Disable submit buttons while a request is in flight (prevents double submits).
