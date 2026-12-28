import { randomUUID } from 'node:crypto'
import Fastify, { LogController, type FastifyInstance, type FastifyBaseLogger } from 'fastify'
import helmet from '@fastify/helmet'
import { AppError, createLogger, type ServerEnv } from '@sync/server-kit'
import { installErrorHandler, sendError } from './plugins/errorHandler.js'
import { installOriginCheck } from './plugins/originCheck.js'
import { healthRoutes, type HealthChecks } from './routes/health.js'

export interface AppDependencies {
  env: ServerEnv
  logger?: FastifyBaseLogger
  checks?: HealthChecks
}

export function buildApp({ env, logger, checks = {} }: AppDependencies): FastifyInstance {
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
  return app
}
