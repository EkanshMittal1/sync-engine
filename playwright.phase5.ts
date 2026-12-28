import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3175'
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: 'auth.spec.ts',
  workers: 1,
  use: { baseURL },
  timeout: 60000,
  webServer: {
    command: 'pnpm --filter @sync/web dev --hostname 127.0.0.1 --port 3175',
    env: { API_PORT: '4175', FOLIO_BROWSER_TEST: '1' },
    url: baseURL + '/login',
    timeout: 120000,
  },
})
