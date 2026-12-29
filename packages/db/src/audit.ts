import type { Tx } from './client.js'

export function recordAudit(
  db: Tx,
  data: { actorId: string; documentId?: string; action: string; metadata?: Record<string, string> },
) {
  return db.auditEvent.create({ data })
}
