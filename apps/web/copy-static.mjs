import { cp } from 'node:fs/promises'

// Next's standalone server needs the static bundle beside the traced server files.
await cp('.next/static', '.next/standalone/apps/web/.next/static', { recursive: true })
