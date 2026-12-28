import type { Tx } from './client.js'

export async function saveAutoRevision(
  tx: Tx,
  documentId: string,
  seq: bigint,
  state: Uint8Array<ArrayBuffer>,
) {
  const where = { documentId, kind: 'AUTO' as const }
  const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }]
  const latest = await tx.documentRevision.findFirst({
    where,
    orderBy,
    select: { createdAt: true },
  })
  if (latest && Date.now() - latest.createdAt.getTime() <= 600000) return
  await tx.documentRevision.create({ data: { ...where, seq, state } })
  const expired = await tx.documentRevision.findMany({
    where,
    orderBy,
    skip: 100,
    select: { id: true },
  })
  if (expired.length)
    await tx.documentRevision.deleteMany({ where: { id: { in: expired.map((r) => r.id) } } })
}
