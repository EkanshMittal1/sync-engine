# Collaborative Sync Engine

Phase 3 adds the Fastify service foundation to Folio. The API currently exposes
only internal health checks. Account and document operations are unavailable
until their routes are implemented.

## Set up a clone

From the repository root, use Node.js 26 (see `.nvmrc`) and pnpm 12.31.0.
Install [Gitleaks 8.24.3](https://github.com/gitleaks/gitleaks/releases/tag/v8.24.3)
for your platform, verify the archive against the release checksums, and put the
`gitleaks` executable on your PATH.

```sh
node --version
npm install -g pnpm@12.31.0
pnpm --version
gitleaks version
pnpm install --frozen-lockfile --strict-peer-dependencies
```

## Preview the web application

Run `pnpm --filter @sync/web dev` and open http://localhost:3000/login.
The other routes are `/register` and `/documents`. Development forwards `/api/*`
to localhost:4000. Set NEXT_PUBLIC_WS_URL in development to override the
default ws://localhost:4001 CSP origin.

For a standalone preview run `pnpm build` then
`HOSTNAME=127.0.0.1 PORT=3000 pnpm --filter @sync/web start`.
Production expects same-origin API routing at the reverse proxy.
Set APP_ORIGIN to the public HTTPS origin behind TLS termination.

## Run the API locally

From the repository root, build the API and start it using the example development settings.

```sh
pnpm --filter @sync/api build
node --env-file=.env.example apps/api/dist/main.js
```

The development listener uses loopback. In production, supply the environment
through the deployment system and keep the service on the private network.
Only expose /api/v1 through the production reverse proxy.

```sh
curl -i http://127.0.0.1:4000/healthz
curl -i http://127.0.0.1:4000/readyz
```

Liveness returns 200. Readiness returns 503 until a database check is wired.
Redis state is informational. See [API decisions](docs/decisions/003-api.md).
Stop with Ctrl+C or SIGTERM.

## Verify Phases 1–3

```sh
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm why -r yjs
pnpm scan:secrets
pnpm exec playwright install chromium --only-shell
pnpm test:phase2
```

- The build compiles the server applications and shared packages to their local
  `dist/` directories. Next.js builds a standalone server and copies its static assets.
- Type checking also covers test files and the Vitest configuration without emitting test code.
- Vitest has nine workspace projects. API, web and server-kit have tests.
  Run `pnpm test --project apps/api` for the API suite.
- Expect one Yjs version, 13.6.33. The workspace override keeps the dependency graph consistent.
- Gitleaks checks all local Git refs and the working directory with redacted output.
  Run it before committing. A finding exits with an error. Investigate locally and rotate
  any exposed credentials. Generated output and installed dependencies are excluded.
- The Phase 2 Chromium suite starts the built server on 127.0.0.1:3172.
  Browser tests intercept API calls to exercise contracts without a backend.
  Full integration and end-to-end commands are reserved for later phases.

## Workspace map

| Directory              | Responsibility                 |
| ---------------------- | ------------------------------ |
| apps/web               | Browser editor                 |
| apps/api               | REST API                       |
| apps/sync              | WebSocket synchronization      |
| packages/protocol      | Message formats                |
| packages/schemas       | Shared validation              |
| packages/db            | PostgreSQL access              |
| packages/auth          | Authentication and permissions |
| packages/server-kit    | Shared server utilities        |
| packages/editor-schema | Editor configuration           |

Start with [environment validation](packages/server-kit/src/env.ts) and its
[tests](packages/server-kit/test/env.test.ts). The tests read the tracked
`.env.example` directly. Keep real values out of that file and out of Git.

See the decisions on [tooling](docs/decisions/001-tooling.md) and
[environment validation](docs/decisions/002-environment.md).
