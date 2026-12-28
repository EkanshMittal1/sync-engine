# PostgreSQL foundation

Prisma 7.10.1 generates TypeScript under packages/db/src/generated with .js
import extensions for the NodeNext build. The generated sources stay out of
Git. Build, typecheck and integration scripts generate them before compilation.

The bootstrap role installs two login roles on a fresh PostgreSQL cluster.
The migrator owns the public schema. Its default grants give app table DML
and sequence usage. The migration revokes access to Prisma's tracking table.
Use a separate disposable shadow database owned by migrator for future
`migrate dev --create-only` runs via SHADOW_DATABASE_URL. Apply reviewed
migrations with `migrate deploy`. Keep applied SQL immutable.

The Phase 3 readiness hook now runs a real query with the application pool.
Closing Fastify disconnects Prisma and its adapter-owned pool. Redis remains
unconfigured. The API must receive only the application database URL.
Development credentials live in ~/.config/folio-sync-engine/.env.phase4
outside the checkout so working-tree secret scanning remains enabled.

Document writes lock the active document before accessing memberships,
updates or revisions. T2 and T3 use a repeatable-read snapshot, including
the head and the ordered tail. Sequences remain bigint inside repositories.
At JSON boundaries use decimal strings. Compaction stores a full Yjs update
and retains at most 100 AUTO revisions. Scheduling belongs to the sync service.

The partial unique index enforces at most one owner. Atomic creation inserts
the owner, and membership operations prohibit removing or changing the owner.
As specified, operators must handle owned documents before deleting users.
