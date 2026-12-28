import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import request, { type Response } from 'supertest'
import { startPostgres } from '../support/postgres.js'
import { buildApp } from '../../apps/api/dist/index.js'
import { createDb, type Db } from '../../packages/db/dist/index.js'
import { loadEnv, serverEnv, createLogger } from '../../packages/server-kit/dist/index.js'
import { verifyPassword, DUMMY_HASH } from '../../packages/auth/dist/index.js'
import { UserResponse, ErrorBody } from '../../packages/schemas/dist/index.js'

let postgres: Awaited<ReturnType<typeof startPostgres>>
let db: Db
beforeAll(async () => {
  postgres = await startPostgres()
  postgres.deploy()
  db = createDb(postgres.appUrl, 10)
}, 120000)
afterAll(async () => {
  try {
    await db?.$disconnect()
  } finally {
    await postgres?.stop()
  }
}, 30000)
const apps = new Set<ReturnType<typeof buildApp>>()
afterEach(async () => {
  for (const app of apps) await app.close()
  apps.clear()
})

const account = () => ({
  email: randomUUID() + '@example.org',
  password: String(randomUUID()),
  displayName: 'Writer',
})
const credentials = ({ email, password }: ReturnType<typeof account>) => ({ email, password })
const base = '/api/v1/auth/'
function cookie(res: Response) {
  const header = res.get('set-cookie')?.[0]
  if (!header) throw Error('Expected a session cookie')
  return header.split(';')[0]!
}
async function setup(production = false) {
  const env = loadEnv(serverEnv, {
    ...parseEnv(readFileSync('.env.example', 'utf8')),
    DATABASE_URL: postgres.appUrl,
    ...(production
      ? {
          NODE_ENV: 'production',
          APP_ORIGIN: 'https://example.org',
          SESSION_COOKIE_NAME: '__Host-sid',
        }
      : {}),
  })
  let logs = ''
  const events: unknown[] = []
  const app = buildApp({
    env,
    db,
    logger: createLogger('trace', {
      write(line) {
        logs += line
      },
    }),
    publishRevocation: async (event) => {
      events.push(event)
    },
  })
  apps.add(app)
  await app.ready()
  const api = request(app.server)
  const post = (route: string) => api.post(base + route).set('Origin', env.APP_ORIGIN)
  const register = (body: ReturnType<typeof account>) => post('register').send(body)
  const login = (body: ReturnType<typeof account>) => post('login').send(credentials(body))
  const me = (sid: string) => api.get(base + 'me').set('Cookie', sid)
  return { api, post, register, login, me, events, logs: () => logs }
}

it('normalizes registration, hashes the password and stores only a session digest', async () => {
  const { register, me, logs } = await setup()
  const body = account()
  const response = await register({
    ...body,
    email: ' ' + body.email.toUpperCase() + ' ',
    displayName: ' Writer ',
  }).expect(201)
  const sid = cookie(response)
  expect(sid.startsWith('sid=')).toBe(true)
  const header = response.get('set-cookie')![0]!
  expect(header).toContain('HttpOnly')
  expect(header).toContain('Path=/')
  expect(header).toContain('SameSite=Lax')
  expect(header).toContain('Max-Age=604800')
  expect(header).not.toMatch(/Secure|Domain=/)
  const raw = sid.slice(4)
  expect(Buffer.from(raw, 'base64url').length).toBe(32)
  const user = await db.user.findUniqueOrThrow({
    where: { email: body.email },
    include: { sessions: true },
  })
  expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
  expect(await verifyPassword(user.passwordHash, body.password)).toBe(true)
  expect(await verifyPassword(DUMMY_HASH, body.password)).toBe(false)
  const session = user.sessions[0]!
  expect(Buffer.from(session.tokenHash).equals(createHash('sha256').update(raw).digest())).toBe(
    true,
  )
  expect(
    Math.abs(session.expiresAt.getTime() - session.createdAt.getTime() - 604800000),
  ).toBeLessThan(2000)
  expect(response.body).toEqual({ user: { id: user.id, email: body.email, displayName: 'Writer' } })
  await me(sid).expect(200, UserResponse.parse(response.body))
  for (const value of [body.password, user.passwordHash, raw, body.email])
    expect(logs().includes(value)).toBe(false)
})

it('uses per-password salts, rotates on login and sets host-only production flags', async () => {
  const { register, login, post } = await setup(true)
  const body = account()
  const first = await register(body).expect(201)
  const second = await login(body).set('Cookie', cookie(first)).expect(200)
  expect(cookie(first) === cookie(second)).toBe(false)
  expect(second.body).toStrictEqual(first.body)
  for (const response of [first, second]) {
    const header = response.get('set-cookie')![0]!
    expect(header.startsWith('__Host-sid=')).toBe(true)
    for (const flag of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax'])
      expect(header.includes(flag)).toBe(true)
    expect(header.includes('Domain=')).toBe(false)
  }
  const another = await register({ ...account(), password: body.password }).expect(201)
  const users = await db.user.findMany({
    where: { id: { in: [first.body.user.id, another.body.user.id] } },
  })
  expect(new Set(users.map((user) => user.passwordHash)).size).toBe(2)
  const cleared = await post('logout').set('Cookie', cookie(second)).expect(204)
  expect(cleared.get('set-cookie')![0]).toMatch(/Max-Age=0.*Secure/)
})

it('serializes duplicate registrations through the unique constraint', async () => {
  const { register } = await setup()
  const body = account()
  const results = await Promise.all([
    register(body),
    register({ ...body, email: body.email.toUpperCase() }),
  ])
  expect(results.map((r) => r.status).sort()).toEqual([201, 409])
  expect(results.find((r) => r.status === 409)?.body.error.code).toBe('EMAIL_TAKEN')
  await register(body).expect(409)
  const user = await db.user.findUniqueOrThrow({
    where: { email: body.email },
    include: { sessions: true },
  })
  expect(user.sessions).toHaveLength(1)
  expect(await db.auditEvent.count({ where: { actorId: user.id } })).toBe(1)
})

it('rejects invalid inputs, unexpected fields, query parameters and unsafe requests', async () => {
  const { api, post } = await setup()
  const body = account()
  for (const extra of [
    { email: 'invalid' },
    { password: 'short' },
    { password: 'a'.repeat(129) },
    { role: 'OWNER' },
    { displayName: '  ' },
  ]) {
    const res = await post('register')
      .send({ ...body, ...extra })
      .expect(400)
    expect(ErrorBody.parse(res.body).error.code).toBe('VALIDATION')
  }
  await post('login').send(body).expect(400)
  await post('login?x=1').send(credentials(body)).expect(400)
  await post('login').type('form').send(credentials(body)).expect(415)
  for (const path of ['register', 'login', 'logout', 'logout-all']) {
    await api
      .post(base + path)
      .set('Origin', 'https://other.example')
      .expect(403)
    await api.post(base + path).expect(403)
  }
  expect(await db.user.count({ where: { email: body.email } })).toBe(0)
})

it('returns identical credential errors except for the server request ID', async () => {
  const { login, register } = await setup()
  const body = account()
  await register(body).expect(201)
  for (const input of [{ ...body, password: 'incorrect' }, account()]) {
    const res = await login(input).expect(401)
    expect(res.body).toStrictEqual({
      error: {
        code: 'BAD_CREDENTIALS',
        message: 'Invalid email or password',
        requestId: res.headers['x-request-id'],
      },
    })
    expect(res.get('set-cookie')).toBeUndefined()
  }
})

it('rejects missing, invalid, and ambiguous cookies', async () => {
  const { api, me, register, post } = await setup()
  const sid = cookie(await register(account()))
  await api.get(base + 'me').expect(401)
  for (const value of ['sid=bad', 'sid=' + 'a'.repeat(43), sid + '; ' + sid])
    await me(value).expect(401)
  for (const path of ['logout', 'logout-all']) await post(path).expect(401)
})

it.each(['absolute', 'idle'])('enforces %s expiry', async (kind) => {
  const { register, me } = await setup()
  const res = await register(account())
  await db.session.updateMany({
    where: { userId: res.body.user.id },
    data:
      kind === 'absolute'
        ? { expiresAt: new Date(0) }
        : { lastSeenAt: new Date(Date.now() - 86400001) },
  })
  await me(cookie(res)).expect(401)
})

it('touches an active session once per minute without extending its absolute lifetime', async () => {
  const { register, me } = await setup()
  const res = await register(account())
  const where = { userId: res.body.user.id }
  const old = new Date(Date.now() - 61000)
  await db.session.updateMany({ where, data: { lastSeenAt: old } })
  const read = () => db.session.findFirstOrThrow({ where })
  const original = await read()
  await me(cookie(res)).expect(200)
  const touched = await read()
  expect(touched.lastSeenAt.getTime()).toBeGreaterThan(old.getTime())
  await me(cookie(res)).expect(200)
  expect((await read()).lastSeenAt).toEqual(touched.lastSeenAt)
  expect(touched.expiresAt).toEqual(original.expiresAt)
})

it('revokes one or all devices, records safe audits and emits committed events', async () => {
  const { register, login, post, me, events } = await setup()
  const body = account()
  const initial = await register(body).expect(201)
  const userId = initial.body.user.id
  const first = cookie(initial)
  const { id: sessionId } = await db.session.findFirstOrThrow({ where: { userId } })
  const second = cookie(await login(body).expect(200))
  const unrelated = cookie(await register(account()).expect(201))
  await post('logout').set('Cookie', first).expect(204)
  await me(first).expect(401)
  await me(second).expect(200)
  const third = cookie(await login(body).expect(200))
  await post('logout-all').set('Cookie', second).expect(204)
  await me(second).expect(401)
  await me(third).expect(401)
  await me(unrelated).expect(200)
  expect(events).toEqual([
    { type: 'session.revoked', sessionId },
    { type: 'user.revoked', userId },
  ])
  const rows = await db.auditEvent.findMany({ where: { actorId: userId }, orderBy: { id: 'asc' } })
  expect(rows.map((r) => r.action)).toEqual([
    'auth.register',
    'auth.login',
    'auth.logout',
    'auth.login',
    'auth.logout-all',
  ])
  expect(rows.every((row) => JSON.stringify(row.metadata) === '{}')).toBe(true)
})

it('limits registration to five per hour per IP', async () => {
  const { register } = await setup()
  for (let i = 0; i < 5; i++) await register(account()).expect(201)
  const limited = await register(account()).expect(429)
  expect(limited.body.error.code).toBe('RATE_LIMITED')
  expect(Number(limited.get('retry-after'))).toBeGreaterThan(3500)
})

it('limits normalized IP/email pairs and the aggregate IP independently', async () => {
  const { login } = await setup()
  const body = account()
  for (let i = 0; i < 5; i++) await login(body).expect(401)
  await login({ ...body, email: body.email.toUpperCase() })
    .expect(429)
    .expect('Retry-After', /^\d+$/)
  for (let i = 0; i < 14; i++) await login(account()).expect(401)
  await login(account()).expect(429)
})

it('limits logout-all across distinct sessions of one user', async () => {
  const { register, login, post } = await setup()
  const body = account()
  let sid = cookie(await register(body))
  for (let i = 0; i < 5; i++) {
    await post('logout-all').set('Cookie', sid).expect(204)
    sid = cookie(await login(body).expect(200))
  }
  await post('logout-all').set('Cookie', sid).expect(429)
})

it('limits authenticated requests per user', async () => {
  const { register, me } = await setup()
  const sid = cookie(await register(account()))
  for (let i = 0; i < 120; i++) await me(sid).expect(200)
  await me(sid).expect(429)
}, 15000)

it('rolls back account and session creation if the audit write fails', async () => {
  const { register, logs } = await setup()
  const body = account()
  const admin = createDb(postgres.migratorUrl, 1)
  const before = await db.session.count()
  try {
    await admin.$executeRaw`REVOKE INSERT ON audit_events FROM app`
    const res = await register(body).expect(500)
    expect(res.get('set-cookie')).toBeUndefined()
    expect(res.body.error.code).toBe('INTERNAL')
    expect(await db.user.count({ where: { email: body.email } })).toBe(0)
    expect(await db.session.count()).toBe(before)
    expect(logs().includes(body.password)).toBe(false)
  } finally {
    try {
      await admin.$executeRaw`GRANT INSERT ON audit_events TO app`
    } finally {
      await admin.$disconnect()
    }
  }
})
