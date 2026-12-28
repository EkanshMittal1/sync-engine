import { defineConfig } from 'vitest/config'

const workspaces = [
  'apps/api',
  'apps/sync',
  'apps/web',
  'packages/auth',
  'packages/db',
  'packages/editor-schema',
  'packages/protocol',
  'packages/schemas',
  'packages/server-kit',
]

export default defineConfig({
  test: {
    projects: workspaces.map((root) => ({
      test: {
        name: root,
        root,
        include: ['test/**/*.{test,spec}.{ts,tsx}'],
      },
    })),
  },
})
