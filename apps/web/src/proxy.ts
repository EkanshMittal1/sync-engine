import { NextResponse, type NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const dev = process.env.NODE_ENV === 'development'
  const pageOrigin =
    process.env.APP_ORIGIN ||
    request.nextUrl.protocol + '//' + (request.headers.get('host') || request.nextUrl.host)
  const socket = new URL(dev ? process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:4001' : pageOrigin)
  if (!dev) socket.protocol = socket.protocol === 'https:' ? 'wss:' : 'ws:'
  if (!['ws:', 'wss:'].includes(socket.protocol)) throw new Error('Expected a WebSocket URL')
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ${socket.origin}`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ')
  const headers = new Headers(request.headers)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}
export const config = { matcher: ['/((?!api/|_next/|favicon.ico).*)'] }
