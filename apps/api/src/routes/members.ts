import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { AppError, type ServerEnv } from '@sync/server-kit'
import type { Db } from '@sync/db'
import { AddMemberBody, ChangeRoleBody, MemberDto, MemberList, Uuid } from '@sync/schemas'
import { requireSession } from '../plugins/session.js'
import { parseBody } from '../plugins/validation.js'
import type { ApiLimits } from '../plugins/rateLimit.js'
import { mutateMember, readMembers, type MemberChanged } from '../services/memberService.js'

interface Options {
  db: Db
  env: ServerEnv
  limits: ApiLimits
  publishMemberChanged?: (event: MemberChanged) => Promise<void>
}

export async function memberRoutes(
  app: FastifyInstance,
  { db, env, limits, publishMemberChanged }: Options,
) {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (req.query && Object.keys(req.query).length)
      throw new AppError(400, 'VALIDATION', 'Invalid request')
  })
  async function actor(req: FastifyRequest, reply: FastifyReply) {
    const { userId } = await requireSession(req, db, env)
    await limits.user(req, reply, userId)
    return userId
  }
  const collection = '/:id/members'
  app.get<{ Params: { id: string } }>(collection, async (req, reply) => {
    const id = parseBody(Uuid.safeParse(req.params.id))
    const actorId = await actor(req, reply)
    return MemberList.parse({ items: await readMembers(db, id, actorId) })
  })
  app.post<{ Params: { id: string } }>(collection, async (req, reply) => {
    const id = parseBody(Uuid.safeParse(req.params.id))
    const actorId = await actor(req, reply)
    await limits.addMember(req, reply, actorId)
    const body = parseBody(AddMemberBody.safeParse(req.body))
    const member = await mutateMember(db, id, actorId, { kind: 'add', ...body })
    return reply.code(201).send(MemberDto.parse(member))
  })
  app.route<{ Params: { id: string; userId: string } }>({
    method: ['PATCH', 'DELETE'],
    url: collection + '/:userId',
    async handler(req, reply) {
      const documentId = parseBody(Uuid.safeParse(req.params.id))
      const userId = parseBody(Uuid.safeParse(req.params.userId)).toLowerCase()
      const actorId = await actor(req, reply)
      const remove = req.method === 'DELETE'
      if (remove && req.body !== undefined) throw new AppError(400, 'VALIDATION', 'Invalid request')
      await (remove ? limits.removeMember : limits.changeMember)(req, reply, actorId)
      const member = await mutateMember(
        db,
        documentId,
        actorId,
        remove
          ? { kind: 'remove', userId }
          : { kind: 'change', userId, ...parseBody(ChangeRoleBody.safeParse(req.body)) },
      )
      try {
        await publishMemberChanged?.({
          type: 'member.changed',
          documentId: documentId.toLowerCase(),
          userId,
        })
      } catch {
        req.log.warn({ event: 'member.publish_failed' })
      }
      return member ? MemberDto.parse(member) : reply.code(204).send()
    },
  })
}
