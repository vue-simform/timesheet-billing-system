---
paths:
  - "docker-compose.yml"
  - "**/Dockerfile"
  - "**/.dockerignore"
  - "client/nginx.conf"
  - "client/security-headers.conf"
---

# Docker / nginx rules

- Use multi-stage builds. Runtime images contain only production deps and build output (`npm prune --omit=dev`).
- Containers run as **non-root** (`USER node` for the server, `nginx-unprivileged` for the client). App files stay root-owned, so the runtime user can only read them.
- Pin base image versions (`node:22-alpine`, `postgres:16`, `nginx-unprivileged:1.27-alpine`). Never use `latest`.
- No secrets in images: `.env` is in `.dockerignore`, and secrets arrive via compose `env_file`/`environment`.
- Postgres and the direct API port are bound to `127.0.0.1` only. Only the client (nginx) port is exposed.
- Every service has `no-new-privileges`. The server has a `HEALTHCHECK`, `init: true` (correct signal handling), and starts only after the DB is healthy; the client starts after the server is healthy.
- nginx: `server_tokens off`, security headers via `include /etc/nginx/snippets/security-headers.conf` in **every** static `location` (nginx drops inherited `add_header` directives otherwise). Don't add these headers to `/api/`, because helmet sets them.
- The clean-clone check must keep working: `cp .env.example .env && docker compose up --build`.
