# Collaborative Sync Engine

Phase 6 adds document permissions and sharing to Folio. For an existing
document, sign in and open `/documents?share=<document UUID>`, then select
**Share**. Document listing and creation are reserved for Phase 7.

All members can see member emails. Owners can add existing accounts, change
non-owner roles and remove people. Editors and viewers can leave. The add
endpoint distinguishes unknown accounts, a deliberate trade-off bounded by
20 attempts per user per hour. The 50-member cap includes the owner.

Membership writes lock the document before checking the caller and target.
Role changes and removals invoke the optional member.changed publisher after
commit. Distributed delivery and socket enforcement await Redis and WebSockets.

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
to 127.0.0.1:4000. Use localhost:3000 in the browser to match APP_ORIGIN. Set NEXT_PUBLIC_WS_URL in development to override the
default ws://localhost:4001 CSP origin.

For a standalone preview run `pnpm build` then
`HOSTNAME=127.0.0.1 PORT=3000 pnpm --filter @sync/web start`.
Production expects same-origin API routing at the reverse proxy.
Set APP_ORIGIN to the public HTTPS origin behind TLS termination.

## Run PostgreSQL and the API locally

Use Docker Desktop with the local Linux context. Run the following once before
creating the database volume. The script creates independent random credentials
in a private environment file outside the repository and refuses overwrites.

```sh
node infra/scripts/init-local.mjs
```

From the repository root in Bash, start the isolated database and deploy migrations.
The project uses loopback port 55432. The PostgreSQL entrypoint runs roles.sql only
when initializing empty storage. Keep the environment file for this volume.

```sh
settings="$HOME/.config/folio-sync-engine/.env.phase4"
docker compose --env-file "$settings" -f infra/compose.test.yaml up -d --wait
pnpm db:generate
pnpm --filter @sync/api build
( source "$settings"; DATABASE_URL="$MIGRATION_DATABASE_URL" pnpm --filter @sync/db exec prisma migrate deploy )
( source "$settings"; DATABASE_URL="$DATABASE_URL" node --env-file=.env.example apps/api/dist/main.js )
```

The development listener uses loopback. In production, supply the environment
through the deployment system and keep the service on the private network.
Only expose /api/v1 through the production reverse proxy.

```sh
curl -i http://127.0.0.1:4000/healthz
curl -i http://127.0.0.1:4000/readyz
```

Liveness returns 200. Readiness returns 200 with a reachable database and 503 otherwise.
Redis state is informational. See [API decisions](docs/decisions/003-api.md).
Stop with Ctrl+C or SIGTERM.

To stop only this PostgreSQL service and keep the data, run
`docker compose --env-file "$settings" -f infra/compose.test.yaml stop postgres`.

## Verify authentication manually

Start the API and web development server in separate terminals as described above.
Visit http://localhost:3000/register and use a new address and a 12–128 character
password. Check that your display name survives a refresh on /documents.
In a private window sign in with the same account. Sign out of one window and
refresh the other to confirm it remains signed in. Sign back in and choose
**Sign out everywhere**. Refresh either window to verify redirection to /login.

The API uses an HttpOnly session cookie. Use the browser's cookie inspector to check
attributes without copying the value. See [authentication decisions](docs/decisions/005-auth.md).

## Verify Phases 1–6

```sh
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm why -r yjs
pnpm scan:secrets
pnpm exec playwright install chromium --only-shell
pnpm test:phase2
pnpm test:phase5
```

- The build compiles the server applications and shared packages to their local
  `dist/` directories. Next.js builds a standalone server and copies its static assets.
- Type checking also covers test files and the Vitest configuration without emitting test code.
- Vitest has nine workspace projects. API, auth, web and server-kit have tests.
  Run `pnpm test --project apps/api` for the API suite.
- Expect one Yjs version, 13.6.33. The workspace override keeps the dependency graph consistent.
- Gitleaks checks all local Git refs and the working directory with redacted output.
  Run it before committing. A finding exits with an error. Investigate locally and rotate
  any exposed credentials. Generated output and installed dependencies are excluded.
- The Phase 2 Chromium suite starts the built server on 127.0.0.1:3172.
  Browser tests intercept API calls to exercise contracts without a backend.
- The Phase 5–6 Chromium suite uses Next.js on 127.0.0.1:3175, Fastify on
  127.0.0.1:4175 and a dedicated PostgreSQL 18 Testcontainer. No API requests
  are intercepted. Run after the regular build and with Docker available.
- Integration tests use the active Docker context and disposable PostgreSQL 18
  storage. They do not use the local Compose database or its credentials.
  See [database decisions](docs/decisions/004-database.md).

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
