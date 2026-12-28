import type { Db, Tx } from './client.js'
import { lockDocument } from './documents.js'

export function getMember(db: Tx, documentId: string, userId: string) {
  return db.documentMember.findUnique({ where: { documentId_userId: { documentId, userId } } })
}

export function setMember(
  db: Db,
  documentId: string,
  userId: string,
  role: 'EDITOR' | 'VIEWER' | null,
) {
  return db.$transaction(async (tx) => {
    if (!(await lockDocument(tx, documentId))) return null
    const current = await getMember(tx, documentId, userId)
    if (current?.role === 'OWNER') throw new Error('Cannot change owner membership')
    const where = { documentId_userId: { documentId, userId } }
    if (!role) return current ? tx.documentMember.delete({ where }) : null
    return tx.documentMember.upsert({
      where,
      create: { documentId, userId, role },
      update: { role },
    })
  })
}
