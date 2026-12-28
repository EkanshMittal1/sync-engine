import { hostname } from 'node:os'
import { pino, type DestinationStream } from 'pino'
import type { ServerEnv } from './env.js'

// Keep request objects, raw URLs, exception messages and arbitrary payloads out of logs.
const fields = new Set([
  'event',
  'requestId',
  'connId',
  'userId',
  'documentId',
  'instanceId',
  'duration',
  'code',
  'method',
  'status',
  'route',
])

export function createLogger(level: ServerEnv['LOG_LEVEL'], stream?: DestinationStream) {
  return pino(
    {
      level,
      base: { instanceId: hostname(), pid: process.pid },
      redact: {
        paths: [
          'cookie',
          'authorization',
          'password',
          'token',
          'body',
          'headers',
          'req',
          'res',
          'err',
          'title',
          'frame',
        ].flatMap((key) => [key, '*.' + key]),
        remove: true,
      },
      formatters: {
        log: (data) => Object.fromEntries(Object.entries(data).filter(([key]) => fields.has(key))),
      },
    },
    stream,
  )
}
