# Collaborative Sync Engine

Phase 1 of 23 establishes the TypeScript workspace for a real-time collaborative editor.
The server configuration validator is implemented. The applications have empty entry points.
No running database, Redis instance, browser, or credentials are needed for this checkpoint.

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

## Verify Phase 1

```sh
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm why -r yjs
pnpm scan:secrets
```

- The build compiles the server applications and shared packages to their local
  `dist/` directories. The web workspace runs a no-output TypeScript check.
- Type checking also covers test files and the Vitest configuration without emitting test code.
- Vitest has nine workspace projects. Only server-kit currently has tests.
  Run `pnpm test --project packages/server-kit` to select it.
- Expect one Yjs version, 13.6.33. The workspace override keeps the dependency graph consistent.
- Gitleaks checks all local Git refs and the working directory with redacted output.
  Run it before committing. A finding exits with an error. Investigate locally and rotate
  any exposed credentials. Generated output and installed dependencies are excluded.
- Development, integration and end-to-end commands are reserved for later phases.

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
