import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '../src/lib/api.js'

afterEach(() => vi.unstubAllGlobals())

it('normalizes login input, sends JSON with same-origin cookies and rejects malformed success data', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ user: { id: 'invalid' } }))
  vi.stubGlobal('fetch', fetch)
  await expect(
    api.auth.login({ email: ' Writer@Example.org ', password: 'short' }),
  ).rejects.toThrow()
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/auth/login',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'writer@example.org', password: 'short' }),
    }),
  )
})

it('rejects unknown registration fields and weak passwords before fetching', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const body = { displayName: 'Writer', email: 'writer@example.org', password: 'short' }
  expect(() => api.auth.register(body)).toThrow()
  const extra = { ...body, password: 'a'.repeat(12), role: 'OWNER' }
  expect(() => api.auth.register(extra)).toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

it('parses structured errors', async () => {
  const detail = { code: 'RATE_LIMITED', message: 'Slow down', requestId: 'test' }
  vi.stubGlobal('fetch', async () => Response.json({ error: detail }, { status: 429 }))
  await expect(api.auth.me()).rejects.toMatchObject({
    status: 429,
    detail,
  } satisfies Partial<ApiError>)
})

it('validates document pages, list limits and cursor encoding', async () => {
  const page = { items: [], nextCursor: null }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ items: [{}], nextCursor: null }))
  vi.stubGlobal('fetch', fetch)
  expect(() => api.documents.list({ limit: 101 })).toThrow()
  await expect(api.documents.list({ cursor: 'a&b' })).resolves.toEqual(page)
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/documents?limit=20&cursor=a%26b')
  await expect(api.documents.list()).rejects.toThrow()
})
