import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'

import { homedir } from 'node:os'
import { join } from 'node:path'

const directory = join(homedir(), '.config', 'folio-sync-engine')
mkdirSync(directory, { recursive: true, mode: 0o700 })
const password = () => randomBytes(32).toString('hex')
const app = password()
const migrator = password()
const settings = [
  'POSTGRES_PASSWORD=' + password(),
  'MIGRATOR_PASSWORD=' + migrator,
  'APP_PASSWORD=' + app,
  'DATABASE_URL=postgresql://app:' + app + '@127.0.0.1:55432/folio',
  'MIGRATION_DATABASE_URL=postgresql://migrator:' + migrator + '@127.0.0.1:55432/folio',
]
writeFileSync(join(directory, '.env.phase4'), settings.join('\n') + '\n', {
  flag: 'wx',
  mode: 0o600,
})
