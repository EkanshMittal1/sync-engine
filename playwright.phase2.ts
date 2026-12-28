import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:3172'
export default defineConfig({
  testDir: 'apps/web/test',
  testMatch: '**/*.browser.ts',
  use: { baseURL },
  webServer: {
    command: 'node apps/web/.next/standalone/apps/web/server.js',
    env: { HOSTNAME: '127.0.0.1', PORT: '3172', APP_ORIGIN: '' },
    url: baseURL + '/login',
  },
})
