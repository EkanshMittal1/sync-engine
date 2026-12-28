# Collaborative Sync Engine • Phase 1 of 23

This checkpoint sets up a TypeScript workspace for three apps and six shared packages. The only application logic so far is the server environment validator. No database, Redis, Docker or credentials are needed for these checks.

## Open in VS Code

1. Extract the ZIP. Open the **sync-engine** folder with **File → Open Folder**. You should see package.json and pnpm-workspace.yaml at the top level.
2. Install Node.js 26 if needed. Open **Terminal → New Terminal** and check that `node -v` starts with v26.
3. Run each line below from that folder. Skip the first line if `pnpm -v` already shows 12.31.0.

```sh
npm install -g pnpm@12.31.0
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm why -r yjs
```

The install needs internet access. Expect 10 passing tests and a single Yjs version, 13.6.33. The compiler creates dist folders. If VS Code asks which TypeScript to use, select the workspace version. The suggested VS Code extensions are optional.

## Read the code in this order

- **pnpm-workspace.yaml** tells pnpm where to find the apps and packages and pins Yjs across them.
- **tsconfig.base.json** defines strict compiler rules. **tsconfig.json** connects the server projects. The web project uses bundler resolution.
- **.env.example** shows the configuration keys. Tests read this example directly. Leave it unchanged and never put real credentials there.
- **packages/server-kit/src/env.ts** checks environment values before a server can start. It reports invalid keys without echoing secrets.
- **packages/server-kit/test/env.test.ts** exercises malformed URLs, ports, cookie settings, proxy ranges and process exit. Try tracing the test for an invalid database URL through loadEnv.
- **docs/decisions/001-tooling.md** explains the ESLint 9 compatibility fallback.

The other package entry points are intentionally empty. There is no page to open yet. The dev, integration and browser test scripts are reserved for later phases.

## Keep a local checkpoint

If you want Git history, run these commands from the extracted folder after the checks pass.

```sh
git init
git add .
git commit -m "Phase 1: TypeScript workspace and environment tests"
```

Phase 2 will add the Next.js pages. Keep this folder for the next step.
