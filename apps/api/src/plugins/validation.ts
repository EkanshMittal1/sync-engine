import { AppError } from '@sync/server-kit'
export function parseBody<T>(
  result:
    | { success: true; data: T }
    | {
        success: false
        error: { issues: readonly { path: PropertyKey[]; code: string; message: string }[] }
      },
): T {
  if (result.success) return result.data
  const details = result.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.code === 'unrecognized_keys' ? 'Unexpected field' : issue.message,
  }))
  throw new AppError(400, 'VALIDATION', 'Invalid request', details)
}
