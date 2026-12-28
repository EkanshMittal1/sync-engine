'use client'

import { useEffect, useState, type SubmitEvent } from 'react'
import { LoginBody, RegisterBody } from '@sync/schemas'
import { api, ApiError } from '../lib/api'
import { Brand } from './Brand'

type Field = 'email' | 'password' | 'displayName'

function authenticate(body: LoginBody | RegisterBody) {
  return 'displayName' in body ? api.auth.register(body) : api.auth.login(body)
}

function failure(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.detail.code) {
      case 'BAD_CREDENTIALS':
        return 'Incorrect email or password. Check both and try again.'
      case 'EMAIL_TAKEN':
        return 'This email is already registered. Try signing in.'
      case 'RATE_LIMITED':
        return 'Too many attempts. Wait a few minutes and try again.'
    }
  }
  return 'We couldn’t reach the account service. Please try again.'
}

export default function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const register = mode === 'register'
  const [visible, setVisible] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    api.auth.me().then(
      () => {
        if (active) window.location.replace('/documents')
      },
      () => {
        /* Public forms remain usable without a session. */
      },
    )
    return () => {
      active = false
    }
  }, [])
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    const result = register ? RegisterBody.safeParse(data) : LoginBody.safeParse(data)
    setMessage('')
    if (!result.success) {
      const messages: Partial<Record<Field, string>> = {}
      for (const issue of result.error.issues) {
        switch (issue.path[0]) {
          case 'displayName':
            messages.displayName = 'Enter a name with 1–60 printable characters.'
            break
          case 'email':
            messages.email = 'Enter a valid email address.'
            break
          case 'password':
            messages.password = register
              ? 'Use 12–128 characters.'
              : 'Enter your password (up to 128 characters).'
        }
      }
      setErrors(messages)
      form
        .querySelector<HTMLInputElement>(
          Object.keys(messages)
            .map((key) => '#' + key)
            .join(','),
        )
        ?.focus()
      return
    }
    setErrors({})
    setBusy(true)
    try {
      await authenticate(result.data)
      window.location.replace('/documents')
    } catch (error) {
      setMessage(failure(error))
      setBusy(false)
    }
  }

  function field(id: Field, label: string, autoComplete: string) {
    const password = id === 'password'
    const hint = errors[id] || (password && register ? 'Use at least 12 characters.' : undefined)
    return (
      <div>
        <label htmlFor={id}>{label}</label>
        <div className="relative">
          <input
            id={id}
            name={id}
            autoComplete={autoComplete}
            required
            type={password && !visible ? 'password' : id === 'email' ? 'email' : 'text'}
            aria-invalid={!!errors[id]}
            aria-describedby={hint ? id + '-hint' : undefined}
            placeholder={
              password ? 'Enter your password' : id === 'email' ? 'you@example.com' : 'Your name'
            }
            onChange={() => {
              setErrors((prev) => ({ ...prev, [id]: undefined }))
              setMessage('')
            }}
          />
          {password && (
            <button
              type="button"
              className="eye"
              aria-label={visible ? 'Hide password' : 'Show password'}
              onClick={() => setVisible(!visible)}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                <circle cx="12" cy="12" r="3" />
                {visible && <path d="M3 3l18 18" />}
              </svg>
            </button>
          )}
        </div>
        {hint && (
          <p id={id + '-hint'} className={errors[id] ? 'error' : 'hint'}>
            {hint}
          </p>
        )}
      </div>
    )
  }
  return (
    <main className="auth">
      <section className="entry">
        <Brand />
        <div className="mx-auto my-auto w-full max-w-[390px] py-12">
          <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
          <p className="mt-2 mb-8">
            {register
              ? 'Get started with a shared writing space.'
              : 'Sign in to your Folio workspace.'}
          </p>
          <form noValidate method="post" onSubmit={submit} className="grid gap-5">
            {register && field('displayName', 'Display name', 'name')}
            {field('email', 'Email address', 'email')}
            {field('password', 'Password', register ? 'new-password' : 'current-password')}
            {message && (
              <p className="error" role="alert">
                {message}
              </p>
            )}
            <button type="submit" className="primary mt-2" disabled={busy}>
              {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}{' '}
              <span aria-hidden="true">→</span>
            </button>
          </form>
          <p className="mt-7 text-center text-sm">
            {register ? 'Already have an account?' : 'New to Folio?'}{' '}
            <a href={register ? '/login' : '/register'}>
              {register ? 'Sign in' : 'Create an account'}
            </a>
          </p>
        </div>
      </section>
      <aside aria-hidden="true">
        <div className="tagline">
          Write together.
          <br />
          <em>Stay in sync.</em>
        </div>
        <svg className="art" viewBox="0 0 620 560" fill="none">
          <defs>
            <linearGradient id="paper" x2="0.7" y2="1">
              <stop stopColor="#ffffff" />
              <stop offset="1" stopColor="#c5d4ff" />
            </linearGradient>
            <path
              id="sheet"
              d="M75 208 Q69 203 79 197 L341 53 Q351 48 361 54 L550 172 Q560 178 549 185 L288 332 Q277 338 268 332Z"
            />
          </defs>
          {Array.from({ length: 17 }, (_, i) => (
            <use
              key={i}
              href="#sheet"
              transform={`translate(0 ${200 - i * 11})`}
              stroke="#c3dcff"
              strokeOpacity={0.35 + i / 32}
              fill="#3860e8"
              fillOpacity=".24"
            />
          ))}
          <use href="#sheet" fill="url(#paper)" />
          <g transform="matrix(.84 .53 -.89 .5 349 94)" fill="#8fa7f3">
            <rect width="94" height="14" rx="4" fill="#3454cb" />
            {[161, 161, 114, 153, 86].map((w, i) => (
              <rect key={i} width={w} height="6" rx="3" y={42 + i * 22} />
            ))}
            <rect y="77" width="132" height="22" fill="#70e3c4" fillOpacity=".7" />
          </g>
          <g stroke="white" strokeWidth="3" strokeLinejoin="round">
            <path fill="#ff906d" d="M382 231l62 10-27 13-6 29z" />
            <path fill="#4bd9b5" d="M217 155l-57 29 9-30-21-22z" />
          </g>
        </svg>
      </aside>
    </main>
  )
}
