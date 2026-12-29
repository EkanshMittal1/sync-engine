import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import request, { type Response } from 'supertest'
import { beforeAll, afterAll, afterEach, it, expect } from 'vitest'
import { startPostgres } from '../support/postgres.js'
import { buildApp } from '../../apps/api/dist/index.js'
import { newToken } from '../../packages/auth/dist/index.js'
import {
  createDb,
  createDocument,
  createUser,
  createSession,
  setMember,
  softDeleteDocument,
  getMember,
  appendUpdate,
  lockDocument,
  type Db,
} from '../../packages/db/dist/index.js'
import { loadEnv, serverEnv } from '../../packages/server-kit/dist/index.js'
import { ErrorBody, MemberDto, MemberList } from '../../packages/schemas/dist/index.js'

let pg: Awaited<ReturnType<typeof startPostgres>>
let db: Db
let app: ReturnType<typeof buildApp>
const origin = 'http://localhost:3000'
const path = (id: string) => '/api/v1/documents/' + id + '/members'

async function actor() {
  const user = await createUser(db, {
    email: randomUUID() + '@example.org',
    displayName: 'Member',
    passwordHash: randomUUID(),
  })
  const { hash, raw } = newToken()
  await createSession(db, {
    userId: user.id,
    tokenHash: hash,
    expiresAt: new Date(Date.now() + 3600000),
  })
  return { ...user, cookie: 'sid=' + raw }
}

beforeAll(async () => {
  pg = await startPostgres()
  pg.deploy()
  db = createDb(pg.appUrl, 10)
}, 120000)
afterEach(async () => {
  await app?.close()
})
afterAll(async () => {
  try {
    await db?.$disconnect()
  } finally {
    await pg?.stop()
  }
}, 30000)

async function fixture() {
  const events: unknown[] = []
  const env = loadEnv(serverEnv, {
    ...parseEnv(readFileSync('.env.example', 'utf8')),
    DATABASE_URL: pg.appUrl,
    LOG_LEVEL: 'silent',
  })
  app = buildApp({
    db,
    env,
    publishMemberChanged: async (event) => {
      events.push(event)
    },
  })
  await app.ready()
  const [owner, editor, viewer, outsider, invitee] = await Promise.all([
    actor(),
    actor(),
    actor(),
    actor(),
    actor(),
  ])
  const { id } = await createDocument(db, { ownerId: owner.id, title: 'Permissions' })
  await setMember(db, id, editor.id, 'EDITOR')
  await setMember(db, id, viewer.id, 'VIEWER')
  return {
    api: request(app.server),
    events,
    id,
    url: path(id),
    owner,
    editor,
    viewer,
    outsider,
    invitee,
  }
}

function error(res: Response, status: number, code: string) {
  expect(res.status).toBe(status)
  expect(res.body).toStrictEqual(ErrorBody.parse(res.body))
  expect(res.body.error.code).toBe(code)
  expect(res.body.error.requestId).toBe(res.headers['x-request-id'])
}

for (const role of ['owner', 'editor', 'viewer', 'outsider', 'anonymous'] as const) {
  for (const method of ['get', 'post', 'patch', 'delete'] as const) {
    it(role + ' × ' + method + ' members', async () => {
      const f = await fixture()
      const url = method === 'get' || method === 'post' ? f.url : f.url + '/' + f.viewer.id
      const req = f.api[method](url).set('Origin', origin)
      if (role !== 'anonymous') req.set('Cookie', f[role].cookie)
      if (method === 'post') req.send({ email: f.invitee.email.toUpperCase(), role: 'EDITOR' })
      if (method === 'patch') req.send({ role: 'EDITOR' })
      const res = await req
      if (role === 'anonymous') return error(res, 401, 'UNAUTHENTICATED')
      if (role === 'outsider') return error(res, 404, 'NOT_FOUND')
      if (method === 'get') {
        expect(res.status).toBe(200)
        expect(res.body).toStrictEqual(MemberList.parse(res.body))
        expect(res.body.items).toHaveLength(3)
        expect(res.body.items).toContainEqual({
          userId: f.owner.id,
          email: f.owner.email,
          displayName: f.owner.displayName,
          role: 'OWNER',
        })
        return
      }
      if (role !== 'owner' && !(role === 'viewer' && method === 'delete'))
        return error(res, 403, 'FORBIDDEN')
      if (method === 'delete') {
        expect(res.status).toBe(204)
        expect(res.text).toBe('')
        expect(await getMember(db, f.id, f.viewer.id)).toBeNull()
      } else {
        expect(res.status).toBe(method === 'post' ? 201 : 200)
        expect(res.body).toStrictEqual(MemberDto.parse(res.body))
        expect(res.body.userId).toBe(method === 'post' ? f.invitee.id : f.viewer.id)
        expect(res.body.role).toBe('EDITOR')
      }
    })
  }
}

it.each(['editor', 'viewer'] as const)(
  'allows %s to leave but not remove a peer or promote themselves',
  async (role) => {
    const f = await fixture()
    const peer = role === 'viewer' ? f.editor : f.viewer
    const headers = { Origin: origin, Cookie: f[role].cookie }
    const self = f.url + '/' + f[role].id
    error(await f.api.delete(f.url + '/' + peer.id).set(headers), 403, 'FORBIDDEN')
    error(await f.api.patch(self).set(headers).send({ role: 'EDITOR' }), 403, 'FORBIDDEN')
    await f.api.delete(self).set(headers).expect(204)
    error(await f.api.get(f.url).set(headers), 404, 'NOT_FOUND')
  },
)

it('protects owners and rejects extra fields, invalid UUIDs and role injection', async () => {
  const { api, url, owner, viewer, invitee, events, id } = await fixture()
  const headers = { Origin: origin, Cookie: owner.cookie }
  const self = url + '/' + owner.id
  error(await api.patch(self).set(headers).send({ role: 'VIEWER' }), 409, 'OWNER_IMMUTABLE')
  error(await api.delete(self).set(headers), 409, 'OWNER_IMMUTABLE')
  for (const body of [
    { email: invitee.email, role: 'OWNER' },
    { email: invitee.email, role: 'VIEWER', userId: owner.id },
    { email: 'bad', role: 'EDITOR' },
    { email: invitee.email },
  ]) {
    error(await api.post(url).set(headers).send(body), 400, 'VALIDATION')
  }
  for (const body of [{ role: 'OWNER' }, { role: 'EDITOR', documentId: id }, {}]) {
    error(
      await api
        .patch(url + '/' + viewer.id)
        .set(headers)
        .send(body),
      400,
      'VALIDATION',
    )
  }
  error(await api.get(path('bad')).set(headers), 400, 'VALIDATION')
  error(await api.get(url + '?role=OWNER').set(headers), 400, 'VALIDATION')
  error(
    await api
      .patch(url + '/bad')
      .set(headers)
      .send({ role: 'VIEWER' }),
    400,
    'VALIDATION',
  )
  error(await api.delete(url + '/bad').set(headers), 400, 'VALIDATION')
  error(await api.delete(self).set(headers).send({ role: 'VIEWER' }), 400, 'VALIDATION')
  error(
    await api.post(url).set(headers).set('Origin', 'https://other.example').send({}),
    403,
    'BAD_ORIGIN',
  )
  error(
    await api
      .post(url)
      .set(headers)
      .send({ email: randomUUID() + '@example.org', role: 'VIEWER' }),
    404,
    'USER_NOT_FOUND',
  )
  expect(await getMember(db, id, owner.id)).toMatchObject({ role: 'OWNER' })
  expect(events).toHaveLength(0)
})

it('scopes all four operations to live documents and composite membership keys', async () => {
  const { api, url, owner, outsider, id, viewer } = await fixture()
  const other = await createDocument(db, { ownerId: outsider.id, title: 'Private' })
  await setMember(db, other.id, viewer.id, 'EDITOR')
  const headers = { Origin: origin, Cookie: owner.cookie }
  error(
    await api
      .patch(url + '/' + outsider.id)
      .set(headers)
      .send({ role: 'VIEWER' }),
    404,
    'NOT_FOUND',
  )
  error(await api.delete(url + '/' + outsider.id).set(headers), 404, 'NOT_FOUND')
  await softDeleteDocument(db, id)
  for (const target of [url, path(other.id), path(randomUUID())]) {
    error(await api.get(target).set(headers), 404, 'NOT_FOUND')
    error(
      await api.post(target).set(headers).send({ email: owner.email, role: 'EDITOR' }),
      404,
      'NOT_FOUND',
    )
    error(
      await api
        .patch(target + '/' + viewer.id)
        .set(headers)
        .send({ role: 'VIEWER' }),
      404,
      'NOT_FOUND',
    )
    error(await api.delete(target + '/' + viewer.id).set(headers), 404, 'NOT_FOUND')
  }
  expect(await getMember(db, other.id, viewer.id)).toMatchObject({ role: 'EDITOR' })
})

it('serializes duplicate adds, records one audit per mutation and publishes changes', async () => {
  const { api, url, owner, id, invitee, events } = await fixture()
  const headers = { Origin: origin, Cookie: owner.cookie }
  const add = () => api.post(url).set(headers).send({ email: invitee.email, role: 'VIEWER' })
  const results = await Promise.all([add(), add()])
  expect(results.map((r) => r.status).sort()).toEqual([201, 409])
  error(
    results.find((r) => r.status === 409)!,
    409,
    'ALREADY_MEMBER',
  )
  const target = url + '/' + invitee.id
  await api.patch(target).set(headers).send({ role: 'EDITOR' }).expect(200)
  await api.delete(target).set(headers).expect(204)
  const event = { type: 'member.changed', documentId: id, userId: invitee.id }
  expect(events).toEqual([event, event])
  const rows = await db.auditEvent.findMany({
    where: { documentId: id, action: { startsWith: 'member.' } },
    orderBy: { id: 'asc' },
  })
  expect(rows.map((r) => r.action)).toEqual(['member.added', 'member.changed', 'member.removed'])
  expect(rows.every((r) => r.actorId === owner.id)).toBe(true)
  expect(rows.map((r) => r.metadata)).toEqual([
    { userId: invitee.id, role: 'VIEWER' },
    { userId: invitee.id, previousRole: 'VIEWER', role: 'EDITOR' },
    { userId: invitee.id, previousRole: 'EDITOR' },
  ])
})

it('rolls back the mutation and suppresses publication if the audit fails', async () => {
  const { api, url, owner, id, editor, events } = await fixture()
  const admin = createDb(pg.migratorUrl, 1)
  try {
    await admin.$executeRaw`REVOKE INSERT ON audit_events FROM app`
    error(
      await api.delete(url + '/' + editor.id).set({ Origin: origin, Cookie: owner.cookie }),
      500,
      'INTERNAL',
    )
    expect(await getMember(db, id, editor.id)).toMatchObject({ role: 'EDITOR' })
    expect(events).toEqual([])
  } finally {
    try {
      await admin.$executeRaw`GRANT INSERT ON audit_events TO app`
    } finally {
      await admin.$disconnect()
    }
  }
})

it('serializes concurrent invitations at the 50-member quota', async () => {
  const { api, url, id, owner, invitee, outsider } = await fixture()
  const users = await db.user.createManyAndReturn({
    data: Array.from({ length: 46 }, () => ({
      email: randomUUID() + '@example.org',
      displayName: 'Reader',
      passwordHash: randomUUID(),
    })),
    select: { id: true },
  })
  await db.documentMember.createMany({
    data: users.map((u) => ({ documentId: id, userId: u.id, role: 'VIEWER' })),
  })
  const res = await Promise.all(
    [invitee, outsider].map((u) =>
      api
        .post(url)
        .set({ Origin: origin, Cookie: owner.cookie })
        .send({ email: u.email, role: 'VIEWER' }),
    ),
  )
  expect(res.map((r) => r.status).sort()).toEqual([201, 409])
  error(
    res.find((r) => r.status === 409)!,
    409,
    'QUOTA',
  )
  expect(await db.documentMember.count({ where: { documentId: id } })).toBe(50)
})

it('serializes concurrent removal and role changes without recreating a membership', async () => {
  const { api, url, id, owner, editor } = await fixture()
  const target = url + '/' + editor.id
  const headers = { Origin: origin, Cookie: owner.cookie }
  const [patch, remove] = await Promise.all([
    api.patch(target).set(headers).send({ role: 'VIEWER' }),
    api.delete(target).set(headers),
  ])
  expect([200, 404]).toContain(patch.status)
  expect(remove.status).toBe(204)
  expect(await getMember(db, id, editor.id)).toBeNull()
})

it('T23: removing an editor during 100 T1 writes prevents every subsequent commit', async () => {
  const { api, url, id, owner, editor } = await fixture()
  const writers = createDb(pg.appUrl, 4)
  const write = () =>
    appendUpdate(writers, { documentId: id, actorId: editor.id, data: new Uint8Array([0, 0]) })
  try {
    // Queue a real writer ahead of removal and more behind it on the same parent row.
    const blocked = async () => {
      const [row] = await db.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%'`
      return row!.n
    }
    const { first, removal, pending } = await db.$transaction(async (tx) => {
      await lockDocument(tx, id)
      const first = write()
      await expect.poll(blocked).toBe(1)
      const removal = api
        .delete(url + '/' + editor.id)
        .set({ Origin: origin, Cookie: owner.cookie })
        .expect(204)
        .then((r) => r.status)
      await expect.poll(blocked).toBe(2)
      const pending = Array.from({ length: 99 }, write)
      await expect.poll(blocked).toBeGreaterThan(2)
      return { first, removal, pending }
    })
    expect(await first).toEqual({ ok: true, seq: 1n })
    expect(await removal).toBe(204)
    const results = await Promise.all(pending)
    expect(results.every((result) => !result.ok && result.reason === 'FORBIDDEN')).toBe(true)
    expect((await db.document.findUniqueOrThrow({ where: { id } })).headSeq).toBe(1n)
    expect(await db.documentUpdate.count({ where: { documentId: id } })).toBe(1)
  } finally {
    await writers.$disconnect()
  }
}, 15000)

it('T05 database guard rejects viewer updates without moving the head', async () => {
  const { viewer, id } = await fixture()
  expect(
    await appendUpdate(db, { documentId: id, actorId: viewer.id, data: new Uint8Array([0, 0]) }),
  ).toEqual({ ok: false, reason: 'FORBIDDEN' })
  expect((await db.document.findUniqueOrThrow({ where: { id } })).headSeq).toBe(0n)
})

it.each(['get', 'post', 'patch', 'delete'] as const)(
  'enforces the per-user %s limit',
  async (method) => {
    const { api, url, owner, editor } = await fixture()
    const call = () => {
      const req = api[method](
        method === 'patch' || method === 'delete' ? url + '/' + editor.id : url,
      ).set({ Origin: origin, Cookie: owner.cookie })
      if (method === 'post') req.send({ role: 'VIEWER', email: editor.email })
      if (method === 'patch') req.send({ role: 'EDITOR' })
      return req
    }
    const limit = { get: 120, post: 20, patch: 60, delete: 60 }[method]
    for (let i = 0; i < limit; i++)
      await call().expect(
        method === 'post' ? 409 : method === 'delete' ? (i === 0 ? 204 : 404) : 200,
      )
    const res = await call()
    error(res, 429, 'RATE_LIMITED')
    expect(Number(res.get('retry-after'))).toBeGreaterThan(method === 'post' ? 3500 : 0)
  },
  15000,
)
