import { randomBytes } from 'node:crypto'
import { argon2id, hash, verify } from 'argon2'

export function hashPassword(password: string) {
  return hash(password, { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })
}
export function verifyPassword(encoded: string, password: string) {
  return verify(encoded, password)
}

// Pay the same verification cost for unknown accounts, including the first login.
export const DUMMY_HASH = await hashPassword(randomBytes(32).toString('hex'))
