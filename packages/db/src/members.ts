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

export function findMembership(db: Tx, documentId: string, userId: string) {
  return db.documentMember.findFirst({
    where: { documentId, userId, document: { deletedAt: null } },
    select: { role: true },
  })
}

const memberFields = {
  userId: true,
  role: true,
  user: { select: { displayName: true, email: true } },
} as const

export function listMembers(db: Tx, documentId: string) {
  return db.documentMember.findMany({
    where: { documentId },
    select: memberFields,
    orderBy: [{ role: 'asc' }, { userId: 'asc' }],
  })
}

export function countMembers(db: Tx, documentId: string) {
  return db.documentMember.count({ where: { documentId } })
}

export function findInvitee(db: Tx, email: string) {
  return db.user.findUnique({ where: { email }, select: { id: true } })
}

// The caller holds the parent row lock. Never upsert a missing PATCH target.
export function insertMember(
  tx: Tx,
  documentId: string,
  userId: string,
  role: 'EDITOR' | 'VIEWER',
) {
  return tx.documentMember.create({ data: { documentId, userId, role }, select: memberFields })
}

export function changeMemberRole(
  tx: Tx,
  documentId: string,
  userId: string,
  role: 'EDITOR' | 'VIEWER',
) {
  return tx.documentMember.update({
    where: { documentId_userId: { documentId, userId }, role: { not: 'OWNER' } },
    data: { role },
    select: memberFields,
  })
}

export function deleteMember(tx: Tx, documentId: string, userId: string) {
  return tx.documentMember.delete({
    where: { documentId_userId: { documentId, userId }, role: { not: 'OWNER' } },
  })
}
