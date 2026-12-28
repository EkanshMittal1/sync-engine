import { readSessionCookie, resolveSession } from '@sync/auth'
import type { Db } from '@sync/db'
import { AppError, type ServerEnv } from '@sync/server-kit'
import type { FastifyRequest } from 'fastify'

export async function requireSession(req: FastifyRequest, db: Db, env: ServerEnv) {
  const raw = readSessionCookie(req.headers.cookie, env.SESSION_COOKIE_NAME)
  const session = raw && (await resolveSession(db, raw, env.SESSION_IDLE_SECONDS))
  if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required')
  return session
}
