import type { Tx } from './client.js'

export function recordAudit(
  db: Tx,
  data: { actorId: string; documentId?: string; action: string },
) {
  return db.auditEvent.create({ data })
}
