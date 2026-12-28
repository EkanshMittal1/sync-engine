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

export function findActiveSession(
  db: Tx,
  tokenHash: Uint8Array<ArrayBuffer>,
  now: Date,
  cutoff: Date,
) {
  return db.session.findFirst({
    where: { tokenHash, expiresAt: { gt: now }, lastSeenAt: { gt: cutoff } },
    select: { id: true, userId: true, lastSeenAt: true, user: { select: { displayName: true } } },
  })
}

export function touchSession(db: Tx, id: string, lastSeenAt: Date, now: Date) {
  return db.session.updateMany({
    where: { id, lastSeenAt, expiresAt: { gt: now } },
    data: { lastSeenAt: now },
  })
}

export function revokeSessions(db: Tx, userId: string, sessionId?: string) {
  return db.session.deleteMany({ where: { userId, ...(sessionId ? { id: sessionId } : {}) } })
}
