import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient, type Prisma } from './generated/prisma/client.js'

export type Db = PrismaClient
export type Tx = Prisma.TransactionClient

export function createDb(url: string, poolMax: number): Db {
  if (!Number.isSafeInteger(poolMax) || poolMax < 1) throw new Error('Invalid DB_POOL_MAX')
  const adapter = new PrismaPg({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: 1200,
  })
  return new PrismaClient({ adapter })
}

export async function databaseReady(db: Db) {
  await db.$queryRaw`SELECT 1`
  return true
}
