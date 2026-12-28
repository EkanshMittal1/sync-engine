import type { Tx } from './client.js'

export function createSession(
  db: Tx,
  data: { userId: string; tokenHash: Uint8Array<ArrayBuffer>; expiresAt: Date; userAgent?: string },
) {
  return db.session.create({ data })
}

export function findSession(db: Tx, tokenHash: Uint8Array<ArrayBuffer>) {
  return db.session.findUnique({ where: { tokenHash } })
}
