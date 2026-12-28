import * as Y from 'yjs'
import type { Db, Tx } from './client.js'
import { lockDocument } from './documents.js'
import { getMember } from './members.js'
import { saveAutoRevision } from './revisions.js'

export type AppendResult =
  { ok: true; seq: bigint } | { ok: false; reason: 'NOT_FOUND' | 'FORBIDDEN' | 'TOO_LARGE' }
export const MAX_DOC_BYTES = 10 * 1024 * 1024

export function appendUpdate(
  db: Db,
  input: { documentId: string; actorId: string; data: Uint8Array<ArrayBuffer> },
): Promise<AppendResult> {
  const { documentId, actorId, data } = input
  return db.$transaction(async (tx): Promise<AppendResult> => {
    const doc = await lockDocument(tx, documentId)
    if (!doc) return { ok: false, reason: 'NOT_FOUND' }
    const member = await getMember(tx, documentId, actorId)
    if (!member || member.role === 'VIEWER') return { ok: false, reason: 'FORBIDDEN' }
    const size = doc.state_bytes + data.byteLength
    if (size > MAX_DOC_BYTES) return { ok: false, reason: 'TOO_LARGE' }
    const seq = doc.head_seq + 1n
    await tx.documentUpdate.create({ data: { documentId, seq, data, actorId } })
    await tx.document.update({
      where: { id: documentId },
      data: { headSeq: seq, stateBytes: size },
    })
    return { ok: true, seq }
  })
}

async function readRange(tx: Tx, documentId: string, headSeq: bigint, since?: bigint) {
  // Avoid transferring a multi-megabyte snapshot on ordinary tail reads.
  const state = await tx.documentState.findFirst({
    where: { documentId, ...(since === undefined ? {} : { uptoSeq: { gt: since } }) },
    select: { uptoSeq: true, state: true },
  })
  const updates = await tx.documentUpdate.findMany({
    where: { documentId, seq: { gt: state?.uptoSeq ?? since ?? 0n, lte: headSeq } },
    orderBy: { seq: 'asc' },
    select: { seq: true, data: true },
  })
  return { headSeq, state, updates }
}

function readDocument(db: Db, documentId: string, since?: bigint) {
  return db.$transaction(
    async (tx) => {
      const doc = await tx.document.findFirst({
        where: { id: documentId, deletedAt: null },
        select: { headSeq: true },
      })
      return doc ? readRange(tx, documentId, doc.headSeq, since) : null
    },
    { isolationLevel: 'RepeatableRead' },
  )
}

export function loadDocument(db: Db, documentId: string) {
  return readDocument(db, documentId)
}

export function fetchSince(db: Db, documentId: string, since: bigint) {
  return readDocument(db, documentId, since)
}

export function compactDocument(db: Db, documentId: string) {
  return db.$transaction(async (tx) => {
    const row = await lockDocument(tx, documentId)
    if (!row) return null
    const { state, updates, headSeq } = await readRange(tx, documentId, row.head_seq)
    const doc = new Y.Doc({ gc: true })
    try {
      if (state) Y.applyUpdate(doc, state.state)
      for (const update of updates) Y.applyUpdate(doc, update.data)
      const encoded = new Uint8Array(Y.encodeStateAsUpdate(doc))
      const snapshot = { state: encoded, uptoSeq: headSeq }
      await tx.documentState.upsert({
        where: { documentId },
        create: { documentId, ...snapshot },
        update: snapshot,
      })
      await tx.documentUpdate.deleteMany({ where: { documentId, seq: { lte: headSeq } } })
      await tx.document.update({
        where: { id: documentId },
        data: { stateBytes: encoded.byteLength },
      })
      await saveAutoRevision(tx, documentId, headSeq, encoded)
      return headSeq
    } finally {
      doc.destroy()
    }
  })
}
