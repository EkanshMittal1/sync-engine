import type { Tx } from './client.js'

export function createUser(
  db: Tx,
  data: { email: string; displayName: string; passwordHash: string },
) {
  return db.user.create({ data, select: { id: true, email: true, displayName: true } })
}

export function findUserByEmail(db: Tx, email: string) {
  return db.user.findUnique({ where: { email } })
}

export function getPublicUser(db: Tx, id: string) {
  return db.user.findUnique({ where: { id }, select: { id: true, email: true, displayName: true } })
}
