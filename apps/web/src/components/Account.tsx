'use client'

import { useEffect, useState } from 'react'
import type { UserDto } from '@sync/schemas'
import { api } from '../lib/api'

export default function Account() {
  const [user, setUser] = useState<UserDto>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    function refresh() {
      api.auth.me().then(
        ({ user }) => {
          if (active) {
            setUser(user)
            setError('')
          }
        },
        () => {
          if (active) setError('Couldn’t check your session. Please refresh.')
        },
      )
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])
  async function signOut(all: boolean) {
    setBusy(true)
    try {
      if (all) await api.auth.logoutAll()
      else await api.auth.logout()
      window.location.replace('/login')
    } catch {
      setError('Couldn’t sign out. Try again.')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm">
      {user && (
        <>
          <span className="max-w-52 truncate font-semibold">{user.displayName}</span>
          <button
            className="font-semibold text-blue-700 hover:underline"
            disabled={busy}
            onClick={() => signOut(false)}
          >
            Sign out
          </button>
          <button
            className="rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-100"
            disabled={busy}
            onClick={() => signOut(true)}
          >
            Sign out everywhere
          </button>
        </>
      )}
      {busy && <span role="status">Signing out…</span>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  )
}
