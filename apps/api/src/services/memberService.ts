import {
  lockDocument,
  getMember,
  listMembers,
  countMembers,
  findInvitee,
  insertMember,
  changeMemberRole,
  deleteMember,
  recordAudit,
  type Db,
} from '@sync/db'
import type { AddMemberBody, ChangeRoleBody, MemberDto } from '@sync/schemas'
import { AppError } from '@sync/server-kit'
import { requireDocument, notFound } from '../plugins/requireDocument.js'

export type MemberChanged = { type: 'member.changed'; documentId: string; userId: string }
type Change =
  | ({ kind: 'add' } & AddMemberBody)
  | ({ kind: 'change'; userId: string } & ChangeRoleBody)
  | { kind: 'remove'; userId: string }

function dto({
  userId,
  role,
  user,
}: {
  userId: string
  role: MemberDto['role']
  user: { email: string; displayName: string }
}): MemberDto {
  return { userId, role, ...user }
}

export function readMembers(db: Db, documentId: string, actorId: string) {
  return db.$transaction(
    async (tx) => {
      await requireDocument('member.list')(tx, documentId, actorId)
      return (await listMembers(tx, documentId)).map(dto)
    },
    { isolationLevel: 'RepeatableRead' },
  )
}

export function mutateMember(db: Db, documentId: string, actorId: string, change: Change) {
  return db.$transaction(async (tx) => {
    if (!(await lockDocument(tx, documentId))) throw notFound()
    // Chapter 6 permits self-removal by an existing non-owner.
    const leaving = change.kind === 'remove' && change.userId === actorId
    await requireDocument(leaving ? 'doc.read' : 'member.manage')(tx, documentId, actorId)
    if (change.kind === 'add') {
      const target = await findInvitee(tx, change.email)
      if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'No account with this email')
      if (await getMember(tx, documentId, target.id))
        throw new AppError(409, 'ALREADY_MEMBER', 'Already a member')
      if ((await countMembers(tx, documentId)) >= 50)
        throw new AppError(409, 'QUOTA', 'Document member limit reached')
      const added = await insertMember(tx, documentId, target.id, change.role)
      await recordAudit(tx, {
        actorId,
        documentId,
        action: 'member.added',
        metadata: { userId: target.id, role: change.role },
      })
      return dto(added)
    }
    const { userId } = change
    const target = await getMember(tx, documentId, userId)
    if (!target) throw notFound()
    if (target.role === 'OWNER')
      throw new AppError(409, 'OWNER_IMMUTABLE', 'Owner membership cannot be changed')
    if (change.kind === 'remove') {
      await deleteMember(tx, documentId, userId)
      await recordAudit(tx, {
        actorId,
        documentId,
        action: 'member.removed',
        metadata: { userId, previousRole: target.role },
      })
      return null
    }
    const updated = await changeMemberRole(tx, documentId, userId, change.role)
    await recordAudit(tx, {
      actorId,
      documentId,
      action: 'member.changed',
      metadata: { userId, previousRole: target.role, role: change.role },
    })
    return dto(updated)
  })
}
