'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

interface Props {
  supabase: SupabaseClient
  onDone: () => void
}

export default function AuthPanel({ supabase, onDone }: Props) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [canResend, setCanResend] = useState(false)
  const [busy, setBusy] = useState(false)

  function switchMode(next: 'login' | 'register' | 'reset') {
    setMode(next)
    setError(null)
    setInfo(null)
    setCanResend(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    setCanResend(false)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const callbackUrl = `${window.location.origin}/auth/callback`

      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        })
        if (err) {
          if (/email not confirmed/i.test(err.message)) {
            setCanResend(true)
            setError(
              'Your email is not confirmed yet. Check your inbox (and spam folder) or resend the confirmation link below.',
            )
            return
          }
          throw err
        }
        onDone()
      } else if (mode === 'register') {
        const trimmedName = name.trim()
        const { data, error: err } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: callbackUrl,
            ...(trimmedName ? { data: { full_name: trimmedName } } : {}),
          },
        })
        if (err) throw err
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError('An account with this email already exists. Try signing in or resetting your password.')
          return
        }
        if (data.session) {
          onDone()
        } else {
          setCanResend(true)
          setInfo('Account created. Check your email (including spam) to confirm your account, then sign in.')
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: callbackUrl,
        })
        if (err) throw err
        setInfo('If an account exists for that email, a password reset link has been sent.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleResend() {
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
      setError('Enter your email address first.')
      return
    }
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      const { error: err } = await supabase.auth.resend({
        type: 'signup',
        email: normalizedEmail,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
      if (err) throw err
      setInfo('Confirmation email resent. Check your inbox and spam folder.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend confirmation email')
    } finally {
      setBusy(false)
    }
  }

  const input =
    'w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-white outline-none focus:border-gold'

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-xl border border-line bg-surface p-5">
      <div className="flex gap-2 text-sm font-semibold">
        {(['login', 'register'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => switchMode(m)}
            className={`flex-1 rounded-lg px-3 py-2 ${mode === m ? 'btn-gold' : 'border border-line text-slate-300'}`}
          >
            {m === 'login' ? 'Sign in' : 'Create account'}
          </button>
        ))}
      </div>
      {mode === 'register' && (
        <input className={input} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
      )}
      <input
        className={input}
        type="email"
        required
        placeholder="Email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {mode !== 'reset' && (
        <input
          className={input}
          type="password"
          required
          minLength={mode === 'register' ? 8 : undefined}
          placeholder={mode === 'register' ? 'Password (min 8 characters)' : 'Password'}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      )}
      {mode === 'login' && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => switchMode('reset')}
            className="text-xs text-slate-400 hover:text-gold"
          >
            Forgot password?
          </button>
        </div>
      )}
      {mode === 'reset' && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="text-xs text-slate-400 hover:text-gold"
          >
            Back to sign in
          </button>
        </div>
      )}
      {error && <p className="text-xs text-bear">{error}</p>}
      {info && <p className="text-xs text-bull">{info}</p>}
      <button disabled={busy} className="btn-gold w-full rounded-lg px-3 py-2 text-sm disabled:opacity-60">
        {busy
          ? 'Please wait…'
          : mode === 'login'
            ? 'Sign in'
            : mode === 'register'
              ? 'Create account'
              : 'Send reset link'}
      </button>
      {canResend && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleResend()}
          className="w-full rounded-lg border border-line px-3 py-2 text-xs font-semibold text-slate-200 hover:border-gold disabled:opacity-60"
        >
          Resend confirmation email
        </button>
      )}
    </form>
  )
}
