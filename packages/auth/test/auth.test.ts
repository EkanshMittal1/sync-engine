import { it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { newToken, hashToken, readSessionCookie, DUMMY_HASH } from '../src/index.js'

it('issues distinct 256-bit opaque cookies with reproducible SHA-256 digests', () => {
  const a = newToken()
  const b = newToken()
  expect(a.raw).not.toEqual(b.raw)
  expect(Buffer.from(a.raw, 'base64url')).toHaveLength(32)
  expect(a.hash).toEqual(new Uint8Array(createHash('sha256').update(a.raw).digest()))
  expect(hashToken(a.raw)).toEqual(a.hash)
})

it('accepts only an unambiguous token with the exact cookie name', () => {
  const { raw } = newToken()
  expect(readSessionCookie('other=x; sid=' + raw + '; flag=y', 'sid')).toBe(raw)
  expect(readSessionCookie('__Host-sid=' + raw, 'sid')).toBeNull()
  expect(readSessionCookie('sid=' + raw + '; sid=' + raw, 'sid')).toBeNull()
  expect(readSessionCookie('sid=' + raw.slice(1), 'sid')).toBeNull()
})

it('uses the specified work factor even for the nonexistent-account hash', () => {
  expect(DUMMY_HASH).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
})
