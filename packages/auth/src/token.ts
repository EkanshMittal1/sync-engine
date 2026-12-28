import { createHash, randomBytes } from 'node:crypto'

export function hashToken(raw: string) {
  return new Uint8Array(createHash('sha256').update(raw).digest())
}

export function newToken() {
  const raw = randomBytes(32).toString('base64url')
  return { raw, hash: hashToken(raw) }
}
