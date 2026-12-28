import type { Db, Tx } from './client.js'
import { recordAudit } from './audit.js'

// All mutations of existing documents lock the parent before accessing child rows.
export async function lockDocument(tx: Tx, id: string) {
  const [row] = await tx.$queryRaw<{ head_seq: bigint; state_bytes: number }[]>`
 SELECT head_seq,state_bytes FROM documents
 WHERE id=${id}::uuid AND deleted_at IS NULL FOR UPDATE`
  return row
}

export function createDocument(db: Db, input: { ownerId: string; title: string }) {
  return db.$transaction(async (tx) => {
    const document = await tx.document.create({ data: { title: input.title } })
    await tx.documentMember.create({
      data: { documentId: document.id, userId: input.ownerId, role: 'OWNER' },
    })
    await recordAudit(tx, {
      actorId: input.ownerId,
      documentId: document.id,
      action: 'document.created',
    })
    return document
  })
}

export function softDeleteDocument(db: Db, documentId: string) {
  return db.$transaction(async (tx) => {
    if (!(await lockDocument(tx, documentId))) return null
    return tx.document.update({ where: { id: documentId }, data: { deletedAt: new Date() } })
  })
}
