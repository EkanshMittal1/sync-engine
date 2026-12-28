import type { NextConfig } from 'next'
import path from 'node:path'

const config: NextConfig = {
  output: 'standalone',
  distDir: process.env.FOLIO_BROWSER_TEST === '1' ? '.next/phase5' : '.next',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    const port = Number(process.env.API_PORT ?? 4000)
    return process.env.NODE_ENV === 'development'
      ? [{ source: '/api/:path*', destination: 'http://127.0.0.1:' + port + '/api/:path*' }]
      : []
  },
}
export default config
