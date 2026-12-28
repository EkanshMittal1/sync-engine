import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { afterEach, expect, it, vi } from 'vitest'
import request, { type Response } from 'supertest'
import { ErrorBody } from '@sync/schemas'
import { AppError, createLogger, loadEnv, serverEnv } from '@sync/server-kit'
import { buildApp, type AppDependencies } from '../src/app.js'

const env = loadEnv(serverEnv, {
  ...parseEnv(readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8')),
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
})
const origin = env.APP_ORIGIN
const apps = new Set<ReturnType<typeof buildApp>>()
afterEach(async () => {
  for (const app of apps) await app.close()
  apps.clear()
})

function setup(options: Partial<AppDependencies> = {}) {
  const app = buildApp({ env, ...options })
  apps.add(app)
  // Test-only routes exercise the global hooks without shipping public write endpoints.
  app.route({
    method: ['POST', 'PATCH', 'DELETE'],
    url: '/write',
    handler: async () => ({ ok: true }),
  })
  app.get('/throw', async () => {
    throw new Error('private-stack-marker')
  })
  app.get('/ip', async (req) => ({ ip: req.ip }))
  return app
}

async function client(options: Partial<AppDependencies> = {}) {
  const app = setup(options)
  await app.ready()
  return request(app.server)
}

function checkError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status)
  const parsed = ErrorBody.parse(res.body)
  expect(res.body).toStrictEqual(parsed)
  expect(parsed.error.code).toBe(code)
  expect(parsed.error.requestId).toBe(res.headers['x-request-id'])
  expect(parsed.error.requestId).toMatch(/^[a-f0-9-]{36}$/)
}

it('initializes without binding a port and closes its HTTP listener and hooks', async () => {
  const app = setup()
  const closed = vi.fn(async () => {})
  app.addHook('onClose', closed)
  await app.ready()
  expect(app.server.listening).toBe(false)
  await app.listen({ host: '127.0.0.1', port: 0 })
  await request(app.server).get('/healthz').expect(200, { status: 'ok' })
  await app.close()
  apps.delete(app)
  expect(app.server.listening).toBe(false)
  expect(closed).toHaveBeenCalledOnce()
})

it('does not call dependencies for health and does not cache checks', async () => {
  const database = vi.fn(async () => true)
  const api = await client({ checks: { database } })
  await api.get('/healthz').expect(200, { status: 'ok' }).expect('cache-control', 'no-store')
  expect(database).not.toHaveBeenCalled()
  await api.get('/readyz').expect(200, { status: 'ready', database: 'up', redis: 'unconfigured' })
  database.mockResolvedValue(false)
  checkError(await api.get('/readyz'), 503, 'UNAVAILABLE')
})

it('fails closed without an injected database', async () => {
  const api = await client()
  checkError(await api.get('/readyz'), 503, 'UNAVAILABLE')
})

it('reports dependency exceptions without exposing details', async () => {
  const api = await client({
    checks: {
      database: async () => {
        throw Error('private-host')
      },
      redis: async () => true,
    },
  })
  const res = await api.get('/readyz').expect('x-redis-status', 'up')
  checkError(res, 503, 'UNAVAILABLE')
  expect(res.text).not.toContain('private-host')
})

it('reports Redis degradation without failing readiness', async () => {
  const api = await client({
    checks: {
      database: async () => true,
      redis: async () => {
        throw Error()
      },
    },
  })
  await api.get('/readyz').expect(200, { status: 'ready', database: 'up', redis: 'down' })
})

it('bounds an unresponsive database check', async () => {
  const api = await client({ checks: { database: () => new Promise(() => {}) } })
  checkError(await api.get('/readyz').timeout(4000), 503, 'UNAVAILABLE')
})

it.each(['/healthz?extra=true', '/readyz?extra=true', '/%zz'])(
  'rejects invalid requests to %s',
  async (path) => {
    const api = await client()
    checkError(await api.get(path), 400, 'VALIDATION')
  },
)

it('generates unique IDs and ignores client request identifiers', async () => {
  const api = await client()
  const ids = new Set()
  for (const path of ['/healthz', '/missing', '/missing']) {
    const res = await api.get(path).set('x-request-id', 'spoof').set('request-id', 'spoof')
    if (path === '/missing') checkError(res, 404, 'NOT_FOUND')
    ids.add(res.headers['x-request-id'])
  }
  expect(ids.size).toBe(3)
  expect(ids.has('spoof')).toBe(false)
})

it('hides exception text and stack traces', async () => {
  const api = await client()
  const res = await api.get('/throw')
  checkError(res, 500, 'INTERNAL')
  expect(res.body.error.message).toBe('Internal server error')
  expect(res.text).not.toMatch(/stack|private-stack-marker/)
})

it('returns public validation details in the shared envelope', async () => {
  const app = setup()
  const details = [{ path: 'field', message: 'Required' }]
  app.get('/invalid', async () => {
    throw new AppError(400, 'VALIDATION', 'Invalid request', details)
  })
  await app.ready()
  const res = await request(app.server).get('/invalid')
  checkError(res, 400, 'VALIDATION')
  expect(res.body.error.details).toEqual(details)
})

it.each(['post', 'patch', 'delete'] as const)('requires an exact origin for %s', async (method) => {
  const api = await client()
  checkError(await api[method]('/write').send({}), 403, 'BAD_ORIGIN')
  for (const invalid of ['null', origin + '/', origin + '.invalid', 'https://other.example']) {
    checkError(
      await api[method]('/write').set('Origin', invalid).type('form').send('a=b'),
      403,
      'BAD_ORIGIN',
    )
  }
  await api[method]('/write')
    .set('Origin', origin)
    .set('Content-Type', 'application/json; charset=utf-8')
    .send({})
    .expect(200, { ok: true })
})

it.each([
  'text/plain',
  'application/jsonp',
  'application/x-www-form-urlencoded',
  'multipart/form-data',
])('rejects %s', async (type) => {
  const api = await client()
  checkError(
    await api.post('/write').set('origin', origin).type(type).send('{}'),
    415,
    'UNSUPPORTED_MEDIA_TYPE',
  )
})

it('rejects missing content type when a body is present', async () => {
  const api = await client()
  checkError(
    await api.post('/write').set('origin', origin).send('{}').unset('content-type'),
    415,
    'UNSUPPORTED_MEDIA_TYPE',
  )
})

it('rejects malformed JSON', async () => {
  const api = await client()
  checkError(
    await api.post('/write').set('origin', origin).type('json').send('{"bad":'),
    400,
    'VALIDATION',
  )
})

it('limits JSON bodies to exactly 16384 bytes', async () => {
  const api = await client()
  const send = (size: number) =>
    api
      .post('/write')
      .set('origin', origin)
      .type('json')
      .send(JSON.stringify('a'.repeat(size - 2)))
  await send(16384).expect(200)
  checkError(await send(16385), 413, 'PAYLOAD_TOO_LARGE')
})

it('sends helmet headers without CORS on success, rejection and preflight', async () => {
  const api = await client()
  for (const res of [
    await api.get('/healthz'),
    await api.post('/write'),
    await api.options('/write').set('Origin', 'https://other.example'),
  ]) {
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBe('DENY')
    expect(res.headers['referrer-policy']).toBe('same-origin')
    expect(res.headers['strict-transport-security']).toContain('max-age=')
    expect(Object.keys(res.headers).some((key) => key.startsWith('access-control-'))).toBe(false)
  }
})

it('trusts forwarded addresses only from the configured network', async () => {
  for (const [cidr, trusted] of [
    ['127.0.0.1/32', true],
    ['192.0.2.0/24', false],
  ] as const) {
    const api = await client({ env: { ...env, TRUST_PROXY_CIDR: cidr } })
    const res = await api.get('/ip').set('X-Forwarded-For', '203.0.113.9').expect(200)
    expect(res.body.ip === '203.0.113.9').toBe(trusted)
  }
})

it('logs structured request events without credentials, payloads, URLs or exceptions', async () => {
  let logs = ''
  const logger = createLogger('trace', {
    write(chunk) {
      logs += chunk
    },
  })
  const api = await client({ logger })
  const secret = 'sensitive-marker'
  logger.info({
    event: 'test',
    password: secret,
    token: secret,
    body: { title: secret },
    headers: { authorization: secret, cookie: secret },
  })
  const res = await api
    .post('/write?token=' + secret)
    .set('Origin', origin)
    .set('Authorization', secret)
    .set('Cookie', 'sid=' + secret)
    .send({ password: secret, title: secret })
  await api.get('/throw')
  await api.get('/' + secret)
  expect(logs).not.toMatch(/sensitive-marker|private-stack-marker/)
  const entries = logs
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(entries).toContainEqual(
    expect.objectContaining({
      event: 'request.completed',
      requestId: res.headers['x-request-id'],
      status: 200,
      duration: expect.any(Number),
    }),
  )
  expect(entries).toContainEqual(
    expect.objectContaining({ event: 'request.failed', code: 'INTERNAL', level: 50 }),
  )
})

it('drains an in-flight request before completing shutdown', async () => {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<boolean>()
  const app = setup({
    checks: {
      database: async () => {
        started.resolve()
        return release.promise
      },
    },
  })
  await app.listen({ host: '127.0.0.1', port: 0 })
  const response = request(app.server)
    .get('/readyz')
    .expect(200)
    .then((res) => res.body)
  await started.promise
  const closing = app.close()
  release.resolve(true)
  await expect(response).resolves.toMatchObject({ status: 'ready' })
  await closing
  apps.delete(app)
  expect(app.server.listening).toBe(false)
})
