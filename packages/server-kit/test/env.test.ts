import { it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { loadEnv, serverEnv } from '../src/env.js'
const sample = parseEnv(readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8'))
it('parses the example and defaults', () => {
  expect(loadEnv(serverEnv, { ...sample, API_PORT: undefined }).API_PORT).toBe(4000)
})
it.each([
  ['APP_ORIGIN', 'http://localhost/path'],
  ['DATABASE_URL', 'secret'],
  ['SYNC_PORT', '4000'],
  ['SESSION_IDLE_SECONDS', '900000'],
  ['TRUST_PROXY_CIDR', '0.0.0.0/0'],
  ['REDIS_URL', 'https://bad'],
  ['DB_POOL_MAX', '-1'],
])('rejects invalid %s', (key, value) => {
  expect(() => loadEnv(serverEnv, { ...sample, [key]: value })).toThrow(key)
})
it('requires HTTPS and host cookies in production', () => {
  const prod = { ...sample, NODE_ENV: 'production' }
  expect(() => loadEnv(serverEnv, prod)).toThrow(/APP_ORIGIN.*SESSION_COOKIE_NAME/)
  expect(
    loadEnv(serverEnv, {
      ...prod,
      APP_ORIGIN: 'https://example.org',
      SESSION_COOKIE_NAME: '__Host-sid',
    }),
  ).toBeDefined()
})
it('exits with readable keys and no secret values', () => {
  const source = new URL('../src/env.ts', import.meta.url).href
  const child = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `import {loadEnv,serverEnv} from '${source}';loadEnv(serverEnv)`],
    { env: { ...sample, DATABASE_URL: 'do-not-print-me' }, encoding: 'utf8' },
  )
  expect(child.status).toBe(1)
  expect(child.stderr).toContain('Invalid environment variables DATABASE_URL')
  expect(child.stderr).not.toContain('do-not-print-me')
})

it('accepts OS variables and returns only server configuration', () => {
  const env = loadEnv(serverEnv, { ...sample, PATH: '/usr/bin', HOME: '/home/test' })
  expect(env).not.toHaveProperty('PATH')
  expect(env).not.toHaveProperty('HOME')
})

it.each(['DATABASE_URL', 'REDIS_URL', 'APP_ORIGIN', 'NODE_ENV', 'TRUST_PROXY_CIDR'])(
  'rejects missing %s',
  (key) => {
    expect(() => loadEnv(serverEnv, { ...sample, [key]: undefined })).toThrow(key)
  },
)

it.each(['0', '65536', '4000.5'])('rejects invalid port %s', (API_PORT) => {
  expect(() => loadEnv(serverEnv, { ...sample, API_PORT })).toThrow('API_PORT')
})

it.each(['::/0', '::1/129', '::1/-1'])('rejects unsafe or invalid IPv6 range %s', (range) => {
  expect(() => loadEnv(serverEnv, { ...sample, TRUST_PROXY_CIDR: range })).toThrow(
    'TRUST_PROXY_CIDR',
  )
})

it('accepts a restricted IPv6 proxy range', () => {
  const range = 'fd00::/64'
  expect(loadEnv(serverEnv, { ...sample, TRUST_PROXY_CIDR: range }).TRUST_PROXY_CIDR).toBe(range)
})

it('reports all invalid keys without disclosing connection strings', () => {
  const invalid = { ...sample, DATABASE_URL: 'invalid-db', REDIS_URL: 'invalid-redis' }
  expect(() => loadEnv(serverEnv, invalid)).toThrow(
    /^Invalid environment variables DATABASE_URL, REDIS_URL$/,
  )
})

it('selects a cookie name compatible with the deployment environment', () => {
  const local = { ...sample, SESSION_COOKIE_NAME: undefined }
  expect(loadEnv(serverEnv, local).SESSION_COOKIE_NAME).toBe('sid')
  expect(
    loadEnv(serverEnv, { ...local, NODE_ENV: 'production', APP_ORIGIN: 'https://example.org' })
      .SESSION_COOKIE_NAME,
  ).toBe('__Host-sid')
})
