'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { EmailOtpType } from '@supabase/supabase-js'
import { supabaseBrowser } from '@/lib/supabase-browser'

type CallbackState = 'loading' | 'confirmed' | 'recovery' | 'error'

const VALID_OTP_TYPES = new Set<EmailOtpType>(['signup', 'email', 'recovery', 'magiclink'])

export default function AuthCallbackPage() {
  const supabase = useMemo(() => supabaseBrowser(), [])
  const router = useRouter()
  const isRecoveryRef = useRef(false)

  const [state, setState] = useState<CallbackState>('loading')
  const [message, setMessage] = useState('Completing authentication…')
  const [newPassword, setNewPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formInfo, setFormInfo] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) {
      setState('error')
      setMessage('Supabase is not configured.')
      return
    }

    let cancelled = false
    let redirectTimer: ReturnType<typeof setTimeout> | null = null

    const searchParams = new URLSearchParams(window.location.search)
    const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash
    const hashParams = new URLSearchParams(rawHash)

    const errDesc =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error')

    if (errDesc) {
      setState('error')
      setMessage(errDesc)
      return
    }

    const linkType = searchParams.get('type') || hashParams.get('type')
    const tokenHash = searchParams.get('token_hash')

    if (linkType === 'recovery') {
      isRecoveryRef.current = true
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return
      if (event === 'PASSWORD_RECOVERY') {
        isRecoveryRef.current = true
        setState('recovery')
        return
      }
      if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && session && !isRecoveryRef.current) {
        setState('confirmed')
        setMessage('Authentication confirmed. Redirecting to dashboard…')
        redirectTimer = setTimeout(() => router.replace('/'), 600)
      }
    })

    async function resolveCallback() {
      if (!supabase) return

      if (tokenHash && linkType && VALID_OTP_TYPES.has(linkType as EmailOtpType)) {
        const { error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: linkType as EmailOtpType,
        })
        if (cancelled) return
        if (otpErr) {
          setState('error')
          setMessage(otpErr.message)
          return
        }
        if (linkType === 'recovery') {
          isRecoveryRef.current = true
          setState('recovery')
          return
        }
        setState('confirmed')
        setMessage('Authentication confirmed. Redirecting to dashboard…')
        redirectTimer = setTimeout(() => router.replace('/'), 600)
        return
      }

      // Allow Supabase browser client's detectSessionInUrl a brief moment to settle
      await new Promise((resolve) => setTimeout(resolve, 250))
      if (cancelled) return

      const { data, error: sessionErr } = await supabase.auth.getSession()
      if (cancelled) return

      if (sessionErr) {
        setState('error')
        setMessage(sessionErr.message)
        return
      }

      if (isRecoveryRef.current && data.session) {
        setState('recovery')
        return
      }

      if (data.session) {
        setState('confirmed')
        setMessage('Authentication confirmed. Redirecting to dashboard…')
        redirectTimer = setTimeout(() => router.replace('/'), 600)
        return
      }

      setState('error')
      setMessage('Link processed or expired. Return to the dashboard to sign in.')
    }

    void resolveCallback()

    return () => {
      cancelled = true
      if (redirectTimer) clearTimeout(redirectTimer)
      sub.subscription.unsubscribe()
    }
  }, [supabase, router])

  async function handlePasswordUpdate(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setFormError(null)
    setFormInfo(null)
    try {
      const { error: err } = await supabase.auth.updateUser({ password: newPassword })
      if (err) throw err
      setFormInfo('Password updated. Redirecting to dashboard…')
      setTimeout(() => router.replace('/'), 800)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update password')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-obsidian px-4">
      <div className="w-full max-w-sm space-y-4 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">
            <span className="gold-text">SF CAPITAL</span> FX
          </h1>
          <p className="mt-1 text-xs text-slate-400">Account verification</p>
        </div>

        {state === 'loading' && <p className="text-sm text-slate-300">{message}</p>}

        {state === 'confirmed' && <p className="text-sm text-bull">{message}</p>}

        {state === 'error' && (
          <div className="space-y-4">
            <p className="text-sm text-bear">{message}</p>
            <Link href="/" className="btn-gold block w-full rounded-lg px-4 py-2 text-center text-xs font-semibold">
              Return to dashboard
            </Link>
          </div>
        )}

        {state === 'recovery' && (
          <form onSubmit={handlePasswordUpdate} className="space-y-3">
            <p className="text-xs text-slate-300">Enter a new password for your account.</p>
            <input
              className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-white outline-none focus:border-gold"
              type="password"
              required
              minLength={8}
              placeholder="New password (min 8 characters)"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            {formError && <p className="text-xs text-bear">{formError}</p>}
            {formInfo && <p className="text-xs text-bull">{formInfo}</p>}
            <button disabled={busy} className="btn-gold w-full rounded-lg px-3 py-2 text-sm disabled:opacity-60">
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
