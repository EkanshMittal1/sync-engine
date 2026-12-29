'use client'
import { useEffect, useState } from 'react'
import type { DocumentPage } from '@sync/schemas'
import ShareDialog from './ShareDialog'
import { api, ApiError } from '../lib/api'

export default function Documents() {
  const [page, setPage] = useState<DocumentPage>()
  const [unavailable, setUnavailable] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    api.documents.list().then(
      (data) => {
        if (active) setPage(data)
      },
      (error) => {
        if (!active) return
        if (error instanceof ApiError && error.status === 404) setUnavailable(true)
        else setFailed(true)
      },
    )
    return () => {
      active = false
    }
  }, [])
  if (unavailable) return <p role="status">Document access is unavailable.</p>
  if (failed)
    return (
      <div role="alert">
        <p>We couldn’t load your documents.</p>
        <button className="primary mt-4" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    )
  if (!page) return <p role="status">Loading documents…</p>
  if (!page.items.length) return <p>No documents yet.</p>
  return (
    <ul className="divide-y divide-slate-200">
      {page.items.map((doc) => (
        <li key={doc.id} className="flex items-center justify-between gap-4 py-5">
          <strong className="break-all">{doc.title}</strong>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-sm sm:inline">{doc.role}</span>
            <ShareDialog
              documentId={doc.id}
              title={doc.title}
              onLeave={() =>
                setPage(
                  (current) =>
                    current && {
                      ...current,
                      items: current.items.filter((item) => item.id !== doc.id),
                    },
                )
              }
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
