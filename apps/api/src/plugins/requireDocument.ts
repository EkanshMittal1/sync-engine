import { can, type Action } from '@sync/auth'
import { findMembership, type Tx } from '@sync/db'
import { AppError } from '@sync/server-kit'

export function notFound() {
  return new AppError(404, 'NOT_FOUND', 'Document or member not found')
}

export function requireDocument(action: Action) {
  return async (db: Tx, documentId: string, actorId: string) => {
    const membership = await findMembership(db, documentId, actorId)
    if (!membership) throw notFound()
    if (!can(membership.role, action))
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions')
  }
}
