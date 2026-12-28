import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { Network } from 'testcontainers'
import { PostgreSqlContainer } from '@testcontainers/postgresql'

const secret = () => randomBytes(32).toString('hex')
export async function startPostgres() {
  // Docker Desktop on Linux uses a per-user socket outside the VM.
  if (!process.env.DOCKER_HOST) {
    const inspect = (format: string) =>
      execFileSync('docker', ['context', 'inspect', '--format', format], {
        encoding: 'utf8',
      }).trim()
    process.env.DOCKER_HOST = inspect('{{.Endpoints.docker.Host}}')
    if (inspect('{{.Name}}') === 'desktop-linux')
      process.env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE = '/var/run/docker.sock'
  }
  const migrator = secret(),
    app = secret()
  const network = await new Network().start()
  try {
    const container = await new PostgreSqlContainer('postgres:18')
      .withNetwork(network)
      .withDatabase('folio_test')
      .withUsername('postgres')
      .withPassword(secret())
      .withEnvironment({ MIGRATOR_PASSWORD: migrator, APP_PASSWORD: app })
      .withCopyFilesToContainer([
        {
          source: 'infra/sql/roles.sql',
          target: '/docker-entrypoint-initdb.d/roles.sql',
          mode: 0o644,
        },
      ])
      .start()
    const url = (name: string, password: string) => {
      const target = new URL(container.getConnectionUri())
      target.username = name
      target.password = password
      return target.href
    }
    const appUrl = url('app', app)
    const migratorUrl = url('migrator', migrator)
    return {
      appUrl,
      migratorUrl,
      deploy() {
        execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'], {
          cwd: 'packages/db',
          env: { ...process.env, DATABASE_URL: migratorUrl },
          stdio: 'pipe',
        })
      },
      async stop() {
        try {
          await container.stop()
        } finally {
          await network.stop()
        }
      },
    }
  } catch (error) {
    await network.stop()
    throw error
  }
}
