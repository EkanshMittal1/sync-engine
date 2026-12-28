import { findActiveSession, touchSession, type Tx } from '@sync/db'
import { hashToken } from './token.js'

export async function resolveSession(db: Tx, rawToken: string, idleSeconds = 86400) {
  const now = new Date()
  const cutoff = new Date(now.getTime() - idleSeconds * 1000)
  const hash = hashToken(rawToken)
  const session = await findActiveSession(db, hash, now, cutoff)
  if (!session) return null
  if (now.getTime() - session.lastSeenAt.getTime() >= 60000) {
    // A competing request may have touched or revoked the same session.
    const { count } = await touchSession(db, session.id, session.lastSeenAt, now)
    if (!count && !(await findActiveSession(db, hash, now, cutoff))) return null
  }
  return { userId: session.userId, sessionId: session.id, displayName: session.user.displayName }
}
export type SessionIdentity = NonNullable<Awaited<ReturnType<typeof resolveSession>>>
