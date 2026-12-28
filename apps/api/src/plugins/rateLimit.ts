import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { AppError } from '@sync/server-kit'

export function authLimits(app: FastifyInstance) {
  const keys = new WeakMap<FastifyRequest, string>()
  function limit(max: number, timeWindow: number) {
    const check = app.createRateLimit({
      max,
      timeWindow,
      keyGenerator: (req) => keys.get(req) ?? req.ip,
    })
    return async (req: FastifyRequest, reply: FastifyReply, key = req.ip) => {
      keys.set(req, key)
      const result = await check(req)
      if (!result.isAllowed && result.isExceeded) {
        reply.header('Retry-After', Math.max(1, result.ttlInSeconds))
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests')
      }
    }
  }
  return {
    register: limit(5, 3600000),
    loginIp: limit(20, 60000),
    loginAccount: limit(5, 60000),
    user: limit(120, 60000),
    logoutAll: limit(5, 3600000),
  }
}
