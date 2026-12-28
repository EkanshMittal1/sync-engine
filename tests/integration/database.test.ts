import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Network, type StartedNetwork } from 'testcontainers'
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'
import request from 'supertest'
import * as Y from 'yjs'
import { buildApp } from '../../apps/api/dist/index.js'
import { loadEnv, serverEnv } from '../../packages/server-kit/dist/index.js'
import {
  createDb,
  databaseReady,
  createUser,
  createSession,
  createDocument,
  appendUpdate,
  softDeleteDocument,
  setMember,
  compactDocument,
  fetchSince,
  loadDocument,
  MAX_DOC_BYTES,
  type Db,
} from '../../packages/db/dist/index.js'

let network: StartedNetwork
let container: StartedPostgreSqlContainer
let db: Db
let migratorUrl: string
let ownerId: string
let otherId: string
let appUrl: string
const secret = () => randomBytes(32).toString('hex')
const user = (email: string) =>
  createUser(db, { email, passwordHash: secret(), displayName: 'Integration' })
const create = (title = 'Test document') => createDocument(db, { title, ownerId })
const append = (documentId: string, data: Uint8Array<ArrayBuffer>, actorId = ownerId) =>
  appendUpdate(db, { documentId, data, actorId })

beforeAll(async () => {
  // Docker Desktop on Linux uses a per-user socket outside the VM.
  if (!process.env.DOCKER_HOST) {
    const inspect = (format: string) =>
      execFileSync('docker', ['context', 'inspect', '--format', format], {
        encoding: 'utf8',
      }).trim()
    process.env.DOCKER_HOST = inspect('{{.Endpoints.docker.Host}}')
    if (inspect('{{.Name}}') === 'desktop-linux')
      process.env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE = '/var/run/docker.sock'
  }
  const migrator = secret(),
    app = secret()
  network = await new Network().start()
  container = await new PostgreSqlContainer('postgres:18')
    .withNetwork(network)
    .withDatabase('folio_test')
    .withUsername('postgres')
    .withPassword(secret())
    .withEnvironment({ MIGRATOR_PASSWORD: migrator, APP_PASSWORD: app })
    .withCopyFilesToContainer([
      {
        source: 'infra/sql/roles.sql',
        target: '/docker-entrypoint-initdb.d/roles.sql',
        mode: 0o644,
      },
    ])
    .start()
  const url = (name: string, password: string) => {
    const target = new URL(container.getConnectionUri())
    target.username = name
    target.password = password
    return target.href
  }
  appUrl = url('app', app)
  migratorUrl = url('migrator', migrator)
  db = createDb(appUrl, 10)
  expect(await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname='public'`).toEqual([])
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'], {
    cwd: 'packages/db',
    env: { ...process.env, DATABASE_URL: migratorUrl },
    stdio: 'pipe',
  })
  ownerId = (await user('owner@example.org')).id
  otherId = (await user('other@example.org')).id
}, 120000)

afterAll(async () => {
  try {
    await db?.$disconnect()
  } finally {
    try {
      await container?.stop()
    } finally {
      await network?.stop()
    }
  }
}, 30000)

it('migrates an empty PostgreSQL 18 schema as migrator and connects as app', async () => {
  const rows =
    await db.$queryRaw`SELECT current_user AS role, current_setting('server_version_num')::int / 10000 AS version, current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement, current_setting('idle_in_transaction_session_timeout') AS idle`
  expect(rows).toEqual([{ role: 'app', version: 18, lock: '5s', statement: '10s', idle: '15s' }])
  const tables = await db.$queryRaw<
    { tablename: string }[]
  >`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tableowner='migrator' ORDER BY tablename`
  expect(tables.map((row) => row.tablename)).toEqual([
    '_prisma_migrations',
    'audit_events',
    'document_members',
    'document_revisions',
    'document_state',
    'document_updates',
    'documents',
    'sessions',
    'users',
  ])
})

it('denies schema changes, migration records and privileged role operations', async () => {
  expect(
    await db.$queryRaw`SELECT rolsuper,rolcreatedb,rolcreaterole,pg_has_role('app','migrator','MEMBER') AS migrator FROM pg_roles WHERE rolname=current_user`,
  ).toEqual([{ rolsuper: false, rolcreatedb: false, rolcreaterole: false, migrator: false }])
  for (const attempt of [
    () => db.$executeRaw`DROP TABLE audit_events`,
    () => db.$executeRaw`CREATE TABLE forbidden(id int)`,
    () => db.$executeRaw`TRUNCATE audit_events`,
    () => db.$queryRaw`SELECT * FROM _prisma_migrations`,
  ])
    await expect(attempt()).rejects.toMatchObject({
      code: 'P2010',
      message: expect.stringMatching(/42501|permission denied|must be owner/i),
    })
})

it('enforces lowercase unique emails and unique session hashes', async () => {
  await expect(user('UPPER@example.org')).rejects.toThrow(/email_lowercase/)
  await expect(user('owner@example.org')).rejects.toMatchObject({ code: 'P2002' })
  const session = {
    userId: otherId,
    tokenHash: new Uint8Array(randomBytes(32)),
    expiresAt: new Date(Date.now() + 60000),
  }
  await createSession(db, session)
  await expect(createSession(db, session)).rejects.toMatchObject({ code: 'P2002' })
})

it('rejects blank titles and negative counters', async () => {
  await expect(create('   ')).rejects.toThrow(/title_not_blank/)
  for (const field of [{ headSeq: -1n }, { stateBytes: -1 }]) {
    await expect(db.document.create({ data: { title: 'x', ...field } })).rejects.toThrow(
      /counters_nonneg/,
    )
  }
})

it('enforces sequence and byte bounds independently of the repository', async () => {
  const { id: documentId } = await create()
  for (const seq of [0n, -1n]) {
    await expect(
      db.documentUpdate.create({ data: { documentId, seq, data: new Uint8Array([1]) } }),
    ).rejects.toThrow(/seq_positive/)
  }
  await expect(
    db.documentUpdate.create({ data: { documentId, seq: 1n, data: new Uint8Array() } }),
  ).rejects.toThrow(/data_bounded/)
  await expect(
    db.$executeRaw`INSERT INTO document_updates(document_id,seq,data) VALUES(${documentId}::uuid,1,decode(repeat('00',10485761),'hex'))`,
  ).rejects.toThrow(/data_bounded/)
})

it('creates the document, owner and audit record together and stores SQL literally', async () => {
  const title = "'); DROP TABLE users; --"
  const doc = await create(title)
  expect(doc.title).toBe(title)
  expect(await db.documentMember.findMany({ where: { documentId: doc.id } })).toMatchObject([
    { userId: ownerId, role: 'OWNER' },
  ])
  expect(await db.auditEvent.findMany({ where: { documentId: doc.id } })).toMatchObject([
    { actorId: ownerId, action: 'document.created', metadata: {} },
  ])
  expect(await db.user.count()).toBeGreaterThanOrEqual(2)
  await expect(
    db.documentMember.create({ data: { documentId: doc.id, userId: otherId, role: 'OWNER' } }),
  ).rejects.toMatchObject({ code: 'P2002' })
  await expect(
    db.documentMember.create({ data: { documentId: doc.id, userId: ownerId, role: 'VIEWER' } }),
  ).rejects.toMatchObject({ code: 'P2002' })
})

it('rolls back creation on an invalid owner foreign key', async () => {
  const title = randomUUID()
  const count = await db.auditEvent.count()
  await expect(createDocument(db, { title, ownerId: randomUUID() })).rejects.toMatchObject({
    code: 'P2003',
  })
  expect(await db.document.count({ where: { title } })).toBe(0)
  expect(await db.auditEvent.count()).toBe(count)
})

it('rejects missing foreign keys for every related model', async () => {
  const documentId = randomUUID(),
    userId = randomUUID(),
    bytes = new Uint8Array([1])
  const { id } = await create()
  for (const operation of [
    () => createSession(db, { userId, expiresAt: new Date(), tokenHash: bytes }),
    () => db.documentMember.create({ data: { userId: ownerId, documentId, role: 'EDITOR' } }),
    () => db.documentMember.create({ data: { userId, documentId: id, role: 'EDITOR' } }),
    () => db.documentState.create({ data: { documentId, state: bytes, uptoSeq: 0n } }),
    () => db.documentUpdate.create({ data: { documentId, data: bytes, seq: 1n } }),
    () =>
      db.documentUpdate.create({ data: { documentId: id, actorId: userId, data: bytes, seq: 1n } }),
    () => db.documentRevision.create({ data: { documentId, state: bytes, seq: 1n, kind: 'AUTO' } }),
    () =>
      db.documentRevision.create({
        data: { documentId: id, createdById: userId, state: bytes, seq: 1n, kind: 'AUTO' },
      }),
  ])
    await expect(operation()).rejects.toMatchObject({ code: 'P2003' })
})

it('cascades children, nulls deleted actors and preserves audit history', async () => {
  const { id: documentId } = await create()
  const { id: userId } = await user('temporary@example.org')
  await createSession(db, {
    userId,
    tokenHash: new Uint8Array(randomBytes(32)),
    expiresAt: new Date(),
  })
  await setMember(db, documentId, userId, 'EDITOR')
  const state = change('survives')
  await append(documentId, state, userId)
  await db.documentRevision.create({
    data: { documentId, seq: 1n, kind: 'MANUAL', createdById: userId, state },
  })
  await db.documentState.create({ data: { documentId, state, uptoSeq: 1n } })
  await db.user.delete({ where: { id: userId } })
  expect(await db.session.count({ where: { userId } })).toBe(0)
  expect(await db.documentMember.count({ where: { userId } })).toBe(0)
  const where = { documentId }
  expect(await db.documentUpdate.findFirst({ where })).toMatchObject({ actorId: null })
  expect(await db.documentRevision.findFirst({ where })).toMatchObject({ createdById: null })
  await db.document.delete({ where: { id: documentId } })
  expect(await db.documentState.count({ where })).toBe(0)
  expect(await db.documentUpdate.count({ where })).toBe(0)
  expect(await db.documentRevision.count({ where })).toBe(0)
  expect(await db.documentMember.count({ where })).toBe(0)
  expect(await db.auditEvent.count({ where })).toBe(1)
})

function change(value: string) {
  const doc = new Y.Doc()
  doc.getMap('data').set(value, true)
  const update = new Uint8Array(Y.encodeStateAsUpdate(doc))
  doc.destroy()
  return update
}

function content(result: Awaited<ReturnType<typeof loadDocument>>) {
  if (!result) throw Error('missing document')
  const doc = new Y.Doc()
  try {
    if (result.state) Y.applyUpdate(doc, result.state.state)
    for (const update of result.updates) Y.applyUpdate(doc, update.data)
    return [...doc.getMap('data').keys()].sort()
  } finally {
    doc.destroy()
  }
}

it('serializes 50 concurrent appends to exactly 1 through 50', async () => {
  const { id } = await create()
  const inputs = Array.from({ length: 50 }, (_, i) => change(String(i)))
  const results = await Promise.all(inputs.map((data) => append(id, data)))
  const expected = inputs.map((_, i) => BigInt(i + 1))
  expect(results.map((r) => (r.ok ? r.seq : 0n)).sort((a, b) => Number(a - b))).toEqual(expected)
  const loaded = await loadDocument(db, id)
  expect(loaded?.headSeq).toBe(50n)
  expect(loaded?.updates.map((u) => u.seq)).toEqual(expected)
  expect(content(loaded)).toHaveLength(50)
  expect(await db.document.findUnique({ where: { id } })).toMatchObject({
    stateBytes: inputs.reduce((n, b) => n + b.byteLength, 0),
  })
}, 15000)

it('preserves bigint sequence precision beyond Number.MAX_SAFE_INTEGER', async () => {
  const headSeq = 9007199254740993n
  const { id } = await db.document.create({
    data: { title: 'BigInt', headSeq, members: { create: { userId: ownerId, role: 'OWNER' } } },
  })
  expect(await append(id, change('large'))).toEqual({ ok: true, seq: headSeq + 1n })
  expect((await fetchSince(db, id, headSeq))?.headSeq).toBe(headSeq + 1n)
})

it('enforces authorization, revocation and soft deletion', async () => {
  const { id } = await create()
  const write = () => append(id, change('edit'), otherId)
  expect(await write()).toEqual({ ok: false, reason: 'FORBIDDEN' })
  await setMember(db, id, otherId, 'VIEWER')
  expect(await write()).toEqual({ ok: false, reason: 'FORBIDDEN' })
  await setMember(db, id, otherId, 'EDITOR')
  expect(await write()).toEqual({ ok: true, seq: 1n })
  await setMember(db, id, otherId, null)
  expect(await write()).toEqual({ ok: false, reason: 'FORBIDDEN' })
  await softDeleteDocument(db, id)
  expect(await append(id, change('deleted'))).toEqual({ ok: false, reason: 'NOT_FOUND' })
  expect(await loadDocument(db, id)).toBeNull()
  expect(await compactDocument(db, id)).toBeNull()
})

it('accepts the 10 MiB boundary and rejects cumulative overflow', async () => {
  const { id } = await create()
  expect(await append(id, new Uint8Array(MAX_DOC_BYTES))).toEqual({ ok: true, seq: 1n })
  expect(await append(id, new Uint8Array([1]))).toEqual({ ok: false, reason: 'TOO_LARGE' })
  expect(await db.document.findUnique({ where: { id } })).toMatchObject({
    headSeq: 1n,
    stateBytes: MAX_DOC_BYTES,
  })
}, 15000)

it('does not advance counters on failed insertion', async () => {
  const { id } = await create()
  await expect(append(id, new Uint8Array())).rejects.toThrow(/data_bounded/)
  expect(await append(id, change('first'))).toEqual({ ok: true, seq: 1n })
})

it('loads consistently across concurrent compaction, then catches up from state or tail', async () => {
  const { id } = await create()
  await append(id, change('a'))
  await append(id, change('b'))
  expect((await fetchSince(db, id, 1n))?.updates.map((u) => u.seq)).toEqual([2n])
  const [, ...reads] = await Promise.all([
    compactDocument(db, id),
    ...Array.from({ length: 12 }, () => loadDocument(db, id)),
  ])
  for (const result of reads) expect(content(result)).toEqual(['a', 'b'])
  const compacted = await loadDocument(db, id)
  expect(compacted?.state?.uptoSeq).toBe(2n)
  expect(compacted?.updates).toHaveLength(0)
  expect((await db.document.findUniqueOrThrow({ where: { id } })).stateBytes).toBe(
    compacted?.state?.state.byteLength,
  )
  await append(id, change('c'))
  const behind = await fetchSince(db, id, 1n)
  expect(behind?.state?.uptoSeq).toBe(2n)
  expect(content(behind)).toEqual(['a', 'b', 'c'])
  const tail = await fetchSince(db, id, 2n)
  expect(tail?.state).toBeNull()
  expect(tail?.updates.map((u) => u.seq)).toEqual([3n])
  await compactDocument(db, id)
  expect(content(await loadDocument(db, id))).toEqual(['a', 'b', 'c'])
  const where = { documentId: id, kind: 'AUTO' as const }
  expect(await db.documentRevision.count({ where })).toBe(1)
  await db.documentRevision.updateMany({
    where,
    data: { createdAt: new Date(Date.now() - 601000) },
  })
  await compactDocument(db, id)
  expect(await db.documentRevision.count({ where })).toBe(2)
})

it('retains the log when Yjs compaction fails', async () => {
  const { id } = await create()
  await append(id, new Uint8Array([255]))
  await expect(compactDocument(db, id)).rejects.toThrow()
  const result = await loadDocument(db, id)
  expect(result?.updates).toHaveLength(1)
  expect(result?.state).toBeNull()
})

it('checks real database readiness over HTTP and fails closed when the database is absent', async () => {
  const settings = parseEnv(readFileSync('.env.example', 'utf8'))
  for (const [url, status] of [
    [appUrl, 200],
    [new URL('/missing_database', appUrl).href, 503],
  ] as const) {
    const env = loadEnv(serverEnv, { ...settings, DATABASE_URL: url, LOG_LEVEL: 'silent' })
    const pool = createDb(env.DATABASE_URL, env.DB_POOL_MAX)
    const api = buildApp({ env, checks: { database: () => databaseReady(pool) } })
    try {
      await api.ready()
      const res = await request(api.server).get('/readyz').expect(status)
      if (status === 503) expect(res.body.error.code).toBe('UNAVAILABLE')
      else expect(res.body.database).toBe('up')
    } finally {
      await api.close()
      await pool.$disconnect()
    }
  }
})

it('rolls back the snapshot, log deletion and byte counter if the final revision write fails', async () => {
  const { id } = await create()
  const data = change('rollback')
  await append(id, data)
  await append(id, data)
  // Fault injection is limited to the disposable test schema. Application work still uses app.
  const admin = createDb(migratorUrl, 1)
  try {
    await admin.$executeRaw`REVOKE INSERT ON document_revisions FROM app`
    await expect(compactDocument(db, id)).rejects.toThrow(/permission denied/i)
    const result = await loadDocument(db, id)
    expect(result?.state).toBeNull()
    expect(result?.updates.map((update) => update.seq)).toEqual([1n, 2n])
    expect((await db.document.findUniqueOrThrow({ where: { id } })).stateBytes).toBe(
      data.byteLength * 2,
    )
  } finally {
    try {
      await admin.$executeRaw`GRANT INSERT ON document_revisions TO app`
    } finally {
      await admin.$disconnect()
    }
  }
})

it('keeps the newest 100 auto revisions without pruning manual or pre-restore states', async () => {
  const { id: documentId } = await create()
  const input = { documentId, state: change('old'), seq: 0n }
  await db.documentRevision.createMany({
    data: [
      ...Array.from({ length: 100 }, (_, i) => ({
        ...input,
        kind: 'AUTO' as const,
        createdAt: new Date(1000 * i),
      })),
      { ...input, kind: 'MANUAL' },
      { ...input, kind: 'PRE_RESTORE' },
    ],
  })
  await append(documentId, change('new'))
  await compactDocument(db, documentId)
  expect(await db.documentRevision.count({ where: { documentId, kind: 'AUTO' } })).toBe(100)
  expect(await db.documentRevision.count({ where: { documentId, kind: { not: 'AUTO' } } })).toBe(2)
  expect(await db.documentRevision.count({ where: { documentId, createdAt: new Date(0) } })).toBe(0)
})

it('preserves 1000 updates through compaction while writes continue', async () => {
  const { id } = await create()
  const doc = new Y.Doc()
  const edits: Uint8Array<ArrayBuffer>[] = []
  doc.on('update', (data: Uint8Array) => edits.push(new Uint8Array(data)))
  for (let i = 0; i < 1000; i++) doc.getText('text').insert(i, 'x')
  doc.destroy()
  const writeBatch = async (start: number) => {
    const results = await Promise.all(
      edits.slice(start, start + 50).map((data) => append(id, data)),
    )
    expect(results.every((result) => result.ok)).toBe(true)
  }
  for (let i = 0; i < 950; i += 50) await writeBatch(i)
  await Promise.all([writeBatch(950), compactDocument(db, id)])
  const result = await loadDocument(db, id)
  expect(result?.headSeq).toBe(1000n)
  expect(result?.updates.length).toBeLessThan(1000)
  const restored = new Y.Doc()
  Y.applyUpdate(restored, result!.state!.state)
  for (const update of result!.updates) Y.applyUpdate(restored, update.data)
  expect(restored.getText('text').toString()).toBe('x'.repeat(1000))
  restored.destroy()
}, 60000)
