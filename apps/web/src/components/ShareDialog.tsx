'use client'

import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { AddMemberBody, type MemberDto } from '@sync/schemas'
import { api, ApiError } from '../lib/api'

function feedback(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.detail.code) {
      case 'USER_NOT_FOUND':
        return 'No Folio account uses that email.'
      case 'ALREADY_MEMBER':
        return 'This person already has access.'
      case 'QUOTA':
        return 'This document already has 50 members.'
      case 'RATE_LIMITED':
        return 'Too many requests. Please try again later.'
      case 'NOT_FOUND':
      case 'FORBIDDEN':
        return 'Access has changed. Reopen sharing to refresh.'
    }
  }
  return 'Couldn’t update sharing. Please try again.'
}

export default function ShareDialog({
  documentId,
  title,
  onLeave,
}: {
  documentId: string
  title?: string
  onLeave?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (visible) dialog.current?.showModal()
  }, [visible])
  const [members, setMembers] = useState<MemberDto[]>([])
  const [self, setSelf] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState('')
  const owner = members.some((m) => m.userId === self && m.role === 'OWNER')
  async function run(operation: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (error) {
      setError(feedback(error))
    } finally {
      setBusy(false)
    }
  }
  function open() {
    setVisible(true)
    setConfirm('')
    setMembers([])
    void run(async () => {
      const [{ user }, { items }] = await Promise.all([api.auth.me(), api.members.list(documentId)])
      setSelf(user.id)
      setMembers(items)
    })
  }
  function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const result = AddMemberBody.safeParse(Object.fromEntries(new FormData(form)))
    if (!result.success) {
      setError('Enter a valid email address and role.')
      return
    }
    void run(async () => {
      const member = await api.members.add(documentId, result.data)
      setMembers((current) => [...current, member])
      form.reset()
    })
  }
  function change(userId: string, role: string) {
    if (role !== 'EDITOR' && role !== 'VIEWER') return
    void run(async () => {
      const member = await api.members.change(documentId, userId, { role })
      setMembers((current) => current.map((m) => (m.userId === userId ? member : m)))
    })
  }
  function remove(userId: string) {
    void run(async () => {
      await api.members.remove(documentId, userId)
      setConfirm('')
      if (userId === self) {
        dialog.current?.close()
        if (onLeave) onLeave()
        else window.location.replace('/documents')
      } else setMembers((current) => current.filter((m) => m.userId !== userId))
    })
  }
  const choices = (
    <>
      <option value="VIEWER">Viewer</option>
      <option value="EDITOR">Editor</option>
    </>
  )
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
        onClick={open}
      >
        Share
      </button>
      {visible && (
        <dialog
          onClose={() => setVisible(false)}
          ref={dialog}
          aria-label="Share document"
          className="m-auto max-h-[90dvh] w-[min(34rem,94vw)] rounded-2xl p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-7"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="break-all text-xl font-semibold">
              {title ? `Share “${title}”` : 'Share document'}
            </h2>
            <button
              aria-label="Close sharing"
              className="px-2 text-2xl"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          <p className="my-4 text-sm">All members can see each other’s email addresses.</p>
          {owner && (
            <form
              className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto]"
              onSubmit={add}
            >
              <input
                className="col-span-2 min-w-0 sm:col-span-1"
                name="email"
                type="email"
                required
                aria-label="Member email"
                placeholder="Email address"
              />
              <select
                className="rounded-lg border border-slate-300 px-2"
                aria-label="New member role"
                name="role"
              >
                {choices}
              </select>
              <button disabled={busy} className="primary">
                Add
              </button>
            </form>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <p role="status" className="text-sm">
              Updating access…
            </p>
          )}
          <ul className="divide-y divide-slate-200">
            {members.map((m) => {
              const mine = m.userId === self
              return (
                <li className="flex flex-wrap items-center gap-3 py-3 text-sm" key={m.userId}>
                  <div className="min-w-32 flex-1 break-all">
                    <strong>
                      {m.displayName}
                      {mine ? ' (you)' : ''}
                    </strong>
                    <p>{m.email}</p>
                  </div>
                  {owner && m.role !== 'OWNER' ? (
                    <select
                      aria-label={'Role for ' + m.email}
                      disabled={busy}
                      value={m.role}
                      className="rounded-lg border border-slate-300 p-2"
                      onChange={(e) => change(m.userId, e.target.value)}
                    >
                      {choices}
                    </select>
                  ) : (
                    <span className="capitalize">{m.role.toLowerCase()}</span>
                  )}
                  {m.role !== 'OWNER' &&
                    (owner || mine) &&
                    (confirm === m.userId ? (
                      <>
                        <button
                          disabled={busy}
                          className="text-red-700"
                          onClick={() => remove(m.userId)}
                        >
                          {mine ? 'Confirm leave' : 'Confirm removal'}
                        </button>
                        <button onClick={() => setConfirm('')}>Cancel</button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        className="text-red-700"
                        onClick={() => setConfirm(m.userId)}
                      >
                        {mine ? 'Leave' : 'Remove'}
                      </button>
                    ))}
                </li>
              )
            })}
          </ul>
        </dialog>
      )}
    </>
  )
}
