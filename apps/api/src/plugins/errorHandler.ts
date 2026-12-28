import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import type { ErrorBody } from '@sync/schemas'
import { AppError } from '@sync/server-kit'

function publicError(error: unknown): AppError {
  if (error instanceof AppError && error.status >= 400 && error.status < 500) return error
  if (error instanceof AppError && error.status === 503)
    return new AppError(503, 'UNAVAILABLE', 'Service unavailable')
  if (error instanceof Error && 'code' in error) {
    switch (error.code) {
      case 'FST_ERR_CTP_BODY_TOO_LARGE':
        return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 16 KiB')
      case 'FST_ERR_CTP_INVALID_MEDIA_TYPE':
        return new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json')
      case 'FST_ERR_CTP_INVALID_CONTENT_LENGTH':
      case 'FST_ERR_CTP_EMPTY_JSON_BODY':
      case 'FST_ERR_CTP_INVALID_JSON_BODY':
      case 'FST_ERR_BAD_URL':
      case 'FST_ERR_MAX_PARAM_LENGTH':
      case 'FST_ERR_VALIDATION':
        return new AppError(400, 'VALIDATION', 'Invalid request')
    }
  }
  return new AppError(500, 'INTERNAL', 'Internal server error')
}

export function sendError(error: unknown, req: FastifyRequest, reply: FastifyReply) {
  const { status, code, message, details } = publicError(error)
  const payload: ErrorBody = {
    error: { code, message, requestId: req.id, ...(details ? { details } : {}) },
  }
  req.log[status >= 500 ? 'error' : 'warn']({ event: 'request.failed', code, status })
  return reply.header('X-Request-Id', req.id).code(status).send(payload)
}

export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler(sendError)
  app.setNotFoundHandler((_req, reply) =>
    reply.send(new AppError(404, 'NOT_FOUND', 'Route not found')),
  )
}
