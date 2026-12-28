import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { cookieOptions } from '@sync/auth'
import type { Db } from '@sync/db'
import { RegisterBody, LoginBody, UserResponse } from '@sync/schemas'
import { AppError, type ServerEnv } from '@sync/server-kit'
import { authLimits } from '../plugins/rateLimit.js'
import { requireSession } from '../plugins/session.js'
import { register, login, currentUser, logout, type Revocation } from '../services/authService.js'

interface Options {
  db: Db
  env: ServerEnv
  publishRevocation?: (event: Revocation) => Promise<void>
}

function parseBody<T>(
  result:
    | { success: true; data: T }
    | {
        success: false
        error: { issues: readonly { path: PropertyKey[]; code: string; message: string }[] }
      },
): T {
  if (result.success) return result.data
  const details = result.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.code === 'unrecognized_keys' ? 'Unexpected field' : issue.message,
  }))
  throw new AppError(400, 'VALIDATION', 'Invalid request', details)
}

export async function authRoutes(app: FastifyInstance, { db, env, publishRevocation }: Options) {
  const limits = authLimits(app)
  const name = env.SESSION_COOKIE_NAME
  const options = cookieOptions(env)
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (req.query && Object.keys(req.query).length)
      throw new AppError(400, 'VALIDATION', 'Invalid request')
  })
  app.post('/register', async (req, reply) => {
    await limits.register(req, reply)
    const body = parseBody(RegisterBody.safeParse(req.body))
    const { user, token } = await register(db, body, env.SESSION_TTL_SECONDS)
    return reply.code(201).setCookie(name, token, options).send(UserResponse.parse({ user }))
  })
  app.post('/login', async (req, reply) => {
    await limits.loginIp(req, reply)
    const body = parseBody(LoginBody.safeParse(req.body))
    await limits.loginAccount(req, reply, req.ip + '|' + body.email)
    const { user, token } = await login(db, body, env.SESSION_TTL_SECONDS)
    return reply.setCookie(name, token, options).send(UserResponse.parse({ user }))
  })
  async function authenticated(req: FastifyRequest, reply: FastifyReply) {
    if (req.body !== undefined) throw new AppError(400, 'VALIDATION', 'Invalid request')
    const session = await requireSession(req, db, env)
    await limits.user(req, reply, session.userId)
    return session
  }
  app.get('/me', async (req, reply) => {
    const session = await authenticated(req, reply)
    return UserResponse.parse({ user: await currentUser(db, session.userId) })
  })
  for (const all of [false, true]) {
    app.post(all ? '/logout-all' : '/logout', async (req, reply) => {
      const session = await authenticated(req, reply)
      if (all) await limits.logoutAll(req, reply, session.userId)
      const event = await logout(db, session, all)
      reply.clearCookie(name, {
        path: '/',
        sameSite: 'lax',
        httpOnly: true,
        secure: options.secure,
      })
      try {
        await publishRevocation?.(event)
      } catch {
        req.log.warn({ event: 'auth.publish_failed' })
      }
      return reply.code(204).send()
    })
  }
}
