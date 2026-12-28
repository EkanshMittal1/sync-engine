import type { NextConfig } from 'next'
import path from 'node:path'

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '../..'),
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return process.env.NODE_ENV === 'development'
      ? [{ source: '/api/:path*', destination: 'http://localhost:4000/api/:path*' }]
      : []
  },
}
export default config
