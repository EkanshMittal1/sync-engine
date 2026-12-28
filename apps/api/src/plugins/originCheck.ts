import type { FastifyInstance } from 'fastify'
import { AppError } from '@sync/server-kit'

export function installOriginCheck(app: FastifyInstance, origin: string) {
  app.addHook('onRequest', async (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return
    if (req.headers.origin !== origin) throw new AppError(403, 'BAD_ORIGIN', 'Invalid origin')
    const type = req.headers['content-type']
    const hasBody =
      req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length']) > 0
    if (
      (hasBody || type !== undefined) &&
      type?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json'
    ) {
      throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json')
    }
  })
}
