export function cookieOptions(env: { NODE_ENV: string; SESSION_TTL_SECONDS: number }) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: env.SESSION_TTL_SECONDS,
  }
}

export function readSessionCookie(header: string | undefined, name: string) {
  let token: string | undefined
  for (const part of header?.split(';') ?? []) {
    const pair = part.trim()
    if (!pair.startsWith(name + '=')) continue
    const value = pair.slice(name.length + 1)
    if (token !== undefined || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null
    token = value
  }
  return token ?? null
}
