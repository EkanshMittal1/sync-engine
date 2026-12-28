import { z } from 'zod'
import { isIP } from 'node:net'

const url = (protocol: RegExp) =>
  z.url({ protocol }).refine((v) => URL.canParse(v) && Boolean(new URL(v).hostname))
const positive = z.coerce.number().int().positive()
const port = positive.max(65535)
export const serverEnv = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    APP_ORIGIN: url(/^https?$/).refine(
      (v) => URL.canParse(v) && new URL(v).origin === v,
      'Expected an origin without a path',
    ),
    DATABASE_URL: url(/^postgres(ql)?$/),
    REDIS_URL: url(/^rediss?$/),
    DB_POOL_MAX: positive.default(10),
    SESSION_COOKIE_NAME: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    SESSION_TTL_SECONDS: positive.default(604800),
    SESSION_IDLE_SECONDS: positive.default(86400),
    TRUST_PROXY_CIDR: z.string().refine((value) => {
      const [ip, bits, ...rest] = value.split('/')
      if (!ip || !bits || rest.length || !/^\d+$/.test(bits)) return false
      const family = isIP(ip)
      return family !== 0 && Number(bits) > 0 && Number(bits) <= (family === 4 ? 32 : 128)
    }, 'Expected a restricted proxy network'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    API_PORT: port.default(4000),
    SYNC_PORT: port.default(4001),
  })
  .transform((env) => ({
    ...env,
    SESSION_COOKIE_NAME:
      env.SESSION_COOKIE_NAME ?? (env.NODE_ENV === 'production' ? '__Host-sid' : 'sid'),
  }))
  .superRefine((env, ctx) => {
    const issue = (key: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message })
    if (env.SESSION_IDLE_SECONDS > env.SESSION_TTL_SECONDS)
      issue('SESSION_IDLE_SECONDS', 'Exceeds session lifetime')
    if (env.API_PORT === env.SYNC_PORT) issue('SYNC_PORT', 'Choose distinct ports')
    if (env.NODE_ENV !== 'production' && env.SESSION_COOKIE_NAME !== 'sid')
      issue('SESSION_COOKIE_NAME', 'Expected sid')
    if (env.NODE_ENV === 'production') {
      if (!env.APP_ORIGIN.startsWith('https://')) issue('APP_ORIGIN', 'HTTPS required')
      if (env.SESSION_COOKIE_NAME !== '__Host-sid')
        issue('SESSION_COOKIE_NAME', 'Expected __Host-sid')
    }
  })
export type ServerEnv = z.infer<typeof serverEnv>
export function loadEnv<T extends z.ZodType>(
  schema: T,
  source: NodeJS.ProcessEnv = process.env,
): z.output<T> {
  const result = schema.safeParse(source)
  if (!result.success)
    throw new Error(
      'Invalid environment variables ' +
        [...new Set(result.error.issues.map((i) => i.path.join('.')))].join(', '),
    )
  return result.data
}
