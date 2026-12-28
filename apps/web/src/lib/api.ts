import {
  DocumentPage,
  ErrorBody,
  ListQuery,
  LoginBody,
  RegisterBody,
  UserResponse,
} from '@sync/schemas'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: ErrorBody['error'],
  ) {
    super(detail.code)
  }
}

async function request<T>(
  path: string,
  schema: { parse(value: unknown): T },
  body?: unknown,
): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  })
  if (response.status === 401 && path !== '/auth/login') window.location.replace('/login')
  const data: unknown = await response.json()
  if (!response.ok) throw new ApiError(response.status, ErrorBody.parse(data).error)
  return schema.parse(data)
}

export const api = {
  auth: {
    login: (body: LoginBody) => request('/auth/login', UserResponse, LoginBody.parse(body)),
    register: (body: RegisterBody) =>
      request('/auth/register', UserResponse, RegisterBody.parse(body)),
    me: () => request('/auth/me', UserResponse),
  },
  documents: {
    list: (query: { cursor?: string; limit?: number } = {}) => {
      const { cursor, limit } = ListQuery.parse(query)
      const params = new URLSearchParams({ limit: String(limit) })
      if (cursor !== undefined) params.set('cursor', cursor)
      return request('/documents?' + params, DocumentPage)
    },
  },
}
