import { createDb, databaseReady } from '@sync/db'
import { createLogger, loadEnv, serverEnv } from '@sync/server-kit'
import { buildApp } from './app.js'

const env = loadEnv(serverEnv)
const logger = createLogger(env.LOG_LEVEL)
const db = createDb(env.DATABASE_URL, env.DB_POOL_MAX)
const app = buildApp({ db, env, logger, checks: { database: () => databaseReady(db) } })
app.addHook('onClose', async () => {
  await db.$disconnect()
})

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  logger.info({ event: 'api.stopping' })
  const deadline = setTimeout(() => process.exit(1), 25000)
  deadline.unref()
  try {
    await app.close()
    logger.info({ event: 'api.stopped' })
  } catch {
    logger.error({ event: 'api.shutdown_failed' })
    process.exitCode = 1
  }
}

try {
  await app.listen({
    port: env.API_PORT,
    host: env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
  })
  logger.info({ event: 'api.started' })
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
} catch {
  logger.error({ event: 'api.start_failed' })
  process.exitCode = 1
  await shutdown()
}
