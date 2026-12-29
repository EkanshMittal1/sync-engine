import { createLimits } from './plugins/rateLimit.js'
import { memberRoutes } from './routes/members.js'
import type { MemberChanged } from './services/memberService.js'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import type { Db } from '@sync/db'
import type { Revocation } from './services/authService.js'
import { authRoutes } from './routes/auth.js'
import { randomUUID } from 'node:crypto'
import Fastify, { LogController, type FastifyInstance, type FastifyBaseLogger } from 'fastify'
import helmet from '@fastify/helmet'
import { AppError, createLogger, type ServerEnv } from '@sync/server-kit'
import { installErrorHandler, sendError } from './plugins/errorHandler.js'
import { installOriginCheck } from './plugins/originCheck.js'
import { healthRoutes, type HealthChecks } from './routes/health.js'

export interface AppDependencies {
  publishMemberChanged?: (event: MemberChanged) => Promise<void>
  db?: Db
  publishRevocation?: (event: Revocation) => Promise<void>
  env: ServerEnv
  logger?: FastifyBaseLogger
  checks?: HealthChecks
}

export function buildApp({
  env,
  logger,
  checks = {},
  db,
  publishRevocation,
  publishMemberChanged,
}: AppDependencies): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger ?? createLogger(env.LOG_LEVEL),
    logController: new LogController({
      disableRequestLogging: true,
      requestIdLogLabel: 'requestId',
    }),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    trustProxy: env.TRUST_PROXY_CIDR,
    bodyLimit: 16 * 1024,
    // Route late requests through our error envelope instead of Fastify’s raw closing response.
    return503OnClosing: false,
    frameworkErrors: sendError,
  })
  installErrorHandler(app)
  app.register(helmet, {
    referrerPolicy: { policy: 'same-origin' },
    frameguard: { action: 'deny' },
  })
  let draining = false
  app.addHook('preClose', async () => {
    draining = true
  })
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Request-Id', req.id)
    if (draining) throw new AppError(503, 'UNAVAILABLE', 'Service unavailable')
  })
  installOriginCheck(app, env.APP_ORIGIN)
  app.addHook('onResponse', async (req, reply) => {
    req.log.info({
      event: 'request.completed',
      method: req.method,
      route: req.routeOptions.url,
      status: reply.statusCode,
      duration: reply.elapsedTime,
    })
  })
  app.register(healthRoutes, checks)
  if (db) {
    app.register(cookie)
    app.register(rateLimit, { global: false })
    app.register(async (scope) => {
      const limits = createLimits(scope)
      scope.register(memberRoutes, {
        prefix: '/api/v1/documents',
        db,
        env,
        limits,
        ...(publishMemberChanged ? { publishMemberChanged } : {}),
      })
      scope.register(authRoutes, {
        limits,
        prefix: '/api/v1/auth',
        env,
        db,
        ...(publishRevocation ? { publishRevocation } : {}),
      })
    })
  }
  return app
}
