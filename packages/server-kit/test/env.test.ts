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
