import type { FastifyInstance } from 'fastify'
import { AppError } from '@sync/server-kit'

type Probe = (signal: AbortSignal) => Promise<boolean>
export interface HealthChecks {
  database?: Probe
  redis?: Probe
}

async function check(probe?: Probe) {
  if (!probe) return 'unconfigured'
  const signal = AbortSignal.timeout(1500)
  try {
    const healthy = await Promise.race([
      probe(signal),
      new Promise<boolean>((resolve) =>
        signal.addEventListener('abort', () => resolve(false), { once: true }),
      ),
    ])
    return healthy === true ? 'up' : 'down'
  } catch {
    return 'down'
  }
}

export async function healthRoutes(app: FastifyInstance, checks: HealthChecks) {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (req.query && Object.keys(req.query).length)
      throw new AppError(400, 'VALIDATION', 'Invalid request')
  })
  app.get('/healthz', async () => ({ status: 'ok' }))
  app.get('/readyz', async (_req, reply) => {
    const [database, redis] = await Promise.all([check(checks.database), check(checks.redis)])
    reply.header('X-Redis-Status', redis)
    if (database !== 'up') throw new AppError(503, 'UNAVAILABLE', 'Service unavailable')
    return { status: 'ready', database, redis }
  })
}
