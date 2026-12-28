import {
  DUMMY_HASH,
  hashPassword,
  newToken,
  verifyPassword,
  type SessionIdentity,
} from '@sync/auth'
import {
  createUser,
  createSession,
  findUserByEmail,
  getPublicUser,
  recordAudit,
  revokeSessions,
  type Db,
  type Tx,
} from '@sync/db'
import type { LoginBody, RegisterBody } from '@sync/schemas'
import { AppError } from '@sync/server-kit'

export type Revocation =
  { type: 'session.revoked'; sessionId: string } | { type: 'user.revoked'; userId: string }

async function issue(tx: Tx, userId: string, ttl: number, action: 'auth.register' | 'auth.login') {
  const { raw, hash } = newToken()
  await createSession(tx, { userId, tokenHash: hash, expiresAt: new Date(Date.now() + ttl * 1000) })
  await recordAudit(tx, { actorId: userId, action })
  return raw
}

export async function register(db: Db, body: RegisterBody, ttl: number) {
  const passwordHash = await hashPassword(body.password)
  return db.$transaction(async (tx) => {
    const user = await createUser(tx, {
      email: body.email,
      displayName: body.displayName,
      passwordHash,
    }).catch((err: unknown) => {
      if (err instanceof Error && 'code' in err && err.code === 'P2002')
        throw new AppError(409, 'EMAIL_TAKEN', 'Email already registered')
      throw err
    })
    return { user, token: await issue(tx, user.id, ttl, 'auth.register') }
  })
}

export async function login(db: Db, body: LoginBody, ttl: number) {
  const account = await findUserByEmail(db, body.email)
  const ok = await verifyPassword(account?.passwordHash ?? DUMMY_HASH, body.password)
  if (!account || !ok) throw new AppError(401, 'BAD_CREDENTIALS', 'Invalid email or password')
  const { id, email, displayName } = account
  const token = await db.$transaction((tx) => issue(tx, id, ttl, 'auth.login'))
  return { user: { id, email, displayName }, token }
}

export async function currentUser(db: Db, id: string) {
  const user = await getPublicUser(db, id)
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required')
  return user
}

export async function logout(
  db: Db,
  { sessionId, userId }: SessionIdentity,
  all: boolean,
): Promise<Revocation> {
  await db.$transaction(async (tx) => {
    await revokeSessions(tx, userId, all ? undefined : sessionId)
    await recordAudit(tx, { actorId: userId, action: all ? 'auth.logout-all' : 'auth.logout' })
  })
  return all ? { type: 'user.revoked', userId } : { type: 'session.revoked', sessionId }
}
