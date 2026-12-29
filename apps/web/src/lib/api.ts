import {
  AddMemberBody,
  ChangeRoleBody,
  MemberDto,
  MemberList,
  Uuid,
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
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(body === undefined
      ? {}
      : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  })
  if (response.status === 204) return schema.parse(undefined)
  if (response.status === 401 && !['/login', '/register'].includes(window.location.pathname))
    window.location.replace('/login')
  const data: unknown = await response.json()
  if (!response.ok) throw new ApiError(response.status, ErrorBody.parse(data).error)
  return schema.parse(data)
}

const emptyResponse = {
  parse(value: unknown) {
    if (value !== undefined) throw new Error('Expected an empty response')
  },
}

function memberPath(id: string) {
  return '/documents/' + Uuid.parse(id) + '/members'
}

export const api = {
  members: {
    list: (id: string) => request(memberPath(id), MemberList),
    add: (id: string, body: AddMemberBody) =>
      request(memberPath(id), MemberDto, AddMemberBody.parse(body)),
    change: (id: string, userId: string, body: ChangeRoleBody) =>
      request(
        memberPath(id) + '/' + Uuid.parse(userId),
        MemberDto,
        ChangeRoleBody.parse(body),
        'PATCH',
      ),
    remove: (id: string, userId: string) =>
      request(memberPath(id) + '/' + Uuid.parse(userId), emptyResponse, undefined, 'DELETE'),
  },
  auth: {
    login: (body: LoginBody) => request('/auth/login', UserResponse, LoginBody.parse(body)),
    register: (body: RegisterBody) =>
      request('/auth/register', UserResponse, RegisterBody.parse(body)),
    me: () => request('/auth/me', UserResponse),
    logout: () => request('/auth/logout', emptyResponse, undefined, 'POST'),
    logoutAll: () => request('/auth/logout-all', emptyResponse, undefined, 'POST'),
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
