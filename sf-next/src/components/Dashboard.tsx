'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabaseBrowser } from '@/lib/supabase-browser'
import type { PublicSignal } from '@/lib/types'
import AuthPanel from './AuthPanel'
import SignalCard from './SignalCard'

interface Settings {
  telegram_channel_url: string
  vip_plan_price_text: string
  announcement_banner: string
}

type Filter = 'ALL' | 'ACTIVE' | 'CLOSED' | 'VIP'

export default function Dashboard() {
  const supabase = useMemo(() => supabaseBrowser(), [])
  const [session, setSession] = useState<Session | null>(null)
  const [signals, setSignals] = useState<PublicSignal[]>([])
  const [premium, setPremium] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [showAuth, setShowAuth] = useState(false)
  const [showVipModal, setShowVipModal] = useState(false)
  const [live, setLive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    try {
      let headers: Record<string, string> = {}
      if (supabase) {
        const { data } = await supabase.auth.getSession()
        if (data.session) headers = { Authorization: `Bearer ${data.session.access_token}` }
      }
      const res = await fetch('/api/signals', {
        cache: 'no-store',
        headers,
      })
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string }
        if (res.status === 503 && errJson.error) {
          setError(errJson.error)
          return
        }
        throw new Error(`HTTP ${res.status}`)
      }
      const json = (await res.json()) as {
        signals: PublicSignal[]
        viewer: { authenticated: boolean; premium: boolean; isAdmin: boolean }
      }
      setSignals(json.signals)
      setPremium(json.viewer.premium)
      setIsAdmin(json.viewer.isAdmin)
      setError(null)
    } catch {
      setError('Unable to load signals right now. Retrying on the next update.')
    }
  }, [supabase])

  // auth state
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_evt, s) => {
      setSession(s)
      void load()
    })
    return () => sub.subscription.unsubscribe()
  }, [supabase, load])

  // settings + initial feed
  useEffect(() => {
    void load()
    if (!supabase) return
    supabase
      .from('site_settings')
      .select('telegram_channel_url, vip_plan_price_text, announcement_banner')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data }) => data && setSettings(data as Settings))
  }, [supabase, load])

  // Realtime: only the price-free signal_events table is streamed; prices are re-fetched via the masked API.
  useEffect(() => {
    if (!supabase) return
    const channel = supabase
      .channel('signal-events')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'signal_events' }, () => {
        if (refetchTimer.current) clearTimeout(refetchTimer.current)
        refetchTimer.current = setTimeout(() => void load(), 250)
      })
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))
    return () => {
      if (refetchTimer.current) clearTimeout(refetchTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [supabase, load])

  const visible = signals.filter((s) => {
    if (filter === 'ACTIVE') return ['ACTIVE', 'TP1_HIT', 'TP2_HIT'].includes(s.status)
    if (filter === 'CLOSED') return ['TP3_HIT', 'SL_HIT', 'CLOSED'].includes(s.status)
    if (filter === 'VIP') return s.is_premium
    return true
  })

  const closed = signals.filter((s) => ['TP3_HIT', 'SL_HIT'].includes(s.status) || s.pips_result !== 0)
  const wins = closed.filter((s) => s.pips_result > 0).length
  const winRate = closed.length ? Math.round((wins / closed.length) * 100) : null
  const netPips = closed.reduce((t, s) => t + s.pips_result, 0)

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      {!supabase && (
        <div className="mt-4 rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-center text-xs text-gold">
          Supabase public keys (<code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>) are not configured yet. Auth and Realtime are paused until configured.
        </div>
      )}

      {settings?.announcement_banner && (
        <div className="mt-4 rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-center text-sm text-gold">
          {settings.announcement_banner}
        </div>
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 py-6">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            <span className="gold-text">SF CAPITAL</span> FX
          </h1>
          <p className="text-xs text-slate-500">Institutional signals · TradingView → Telegram → Web</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className={`live-dot h-2 w-2 rounded-full ${live ? 'bg-bull' : 'bg-slate-600'}`} />
            {!supabase ? 'Setup required' : live ? 'Realtime connected' : 'Connecting…'}
          </span>
          {settings?.telegram_channel_url && (
            <a
              href={settings.telegram_channel_url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-gold"
            >
              Telegram
            </a>
          )}
          {session && supabase ? (
            <div className="flex items-center gap-2">
              {session.user.email && (
                <span className="hidden max-w-[180px] truncate text-xs text-slate-400 sm:inline" title={session.user.email}>
                  {session.user.email}
                </span>
              )}
              <button
                onClick={() => {
                  setPremium(false)
                  setIsAdmin(false)
                  void supabase.auth.signOut()
                }}
                className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:border-gold"
              >
                Sign out ({isAdmin ? 'ADMIN' : premium ? 'VIP' : 'FREE'})
              </button>
            </div>
          ) : (
            <button
              onClick={() => supabase && setShowAuth(true)}
              disabled={!supabase}
              className="btn-gold rounded-lg px-4 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              title={supabase ? 'Sign in or register' : 'Configure Supabase env vars to enable authentication'}
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      <section className="grid grid-cols-3 gap-3">
        {[
          ['Win rate', winRate === null ? 'N/A' : `${winRate}%`],
          ['Net pips', closed.length ? `${netPips > 0 ? '+' : ''}${Math.round(netPips * 10) / 10}` : 'N/A'],
          ['Resolved signals', String(closed.length)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-gold">{value}</div>
          </div>
        ))}
      </section>

      {!premium && settings?.vip_plan_price_text && (
        <p className="mt-4 text-center text-xs text-slate-400">
          VIP: <span className="text-gold">{settings.vip_plan_price_text}</span>
        </p>
      )}

      <nav className="mt-6 flex flex-wrap gap-2">
        {(['ALL', 'ACTIVE', 'CLOSED', 'VIP'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              filter === f ? 'btn-gold' : 'border border-line text-slate-300 hover:border-gold'
            }`}
          >
            {f === 'ALL' ? 'All' : f === 'ACTIVE' ? 'Active' : f === 'CLOSED' ? 'Closed' : 'VIP only'}
          </button>
        ))}
      </nav>

      {error && <p className="mt-4 text-sm text-bear">{error}</p>}

      <main className="mt-4 grid gap-4 md:grid-cols-2">
        {visible.length === 0 && !error && (
          <div className="col-span-full rounded-xl border border-dashed border-line p-10 text-center text-sm text-slate-500">
            Waiting for the next TradingView alert…
          </div>
        )}
        {visible.map((s) => (
          <SignalCard
            key={s.id}
            signal={s}
            onUnlock={() => {
              if (session) setShowVipModal(true)
              else if (supabase) setShowAuth(true)
            }}
          />
        ))}
      </main>

      <p className="mt-10 text-center text-[11px] text-slate-600">
        Trading involves substantial risk. Signals are educational and not investment advice.
      </p>

      {showAuth && supabase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowAuth(false)}
        >
          <div onClick={(e) => e.stopPropagation()}>
            <AuthPanel
              supabase={supabase}
              onDone={() => {
                setShowAuth(false)
                void load()
              }}
            />
          </div>
        </div>
      )}

      {showVipModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowVipModal(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-xl border border-gold/40 bg-surface p-6 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vip-upgrade-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold">VIP Membership</p>
                <h2 id="vip-upgrade-title" className="text-lg font-extrabold text-white">
                  Unlock Full Entry, SL &amp; TP1–TP3
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowVipModal(false)}
                className="rounded-lg border border-line px-2.5 py-1 text-xs text-slate-400 hover:border-gold hover:text-white"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <p className="text-sm text-slate-300">
              Your account is currently on the <strong className="text-white">FREE</strong> tier. Upgrade to{' '}
              <strong className="text-gold">PREMIUM</strong> to reveal full Entry, Stop Loss, and Take Profit levels in real time.
            </p>
            <div className="rounded-lg border border-line bg-obsidian p-3 font-mono text-xs text-gold">
              {settings?.vip_plan_price_text || 'Premium $100 / 30 days · Premium Plus $800 / 365 days'}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowVipModal(false)}
                className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-slate-300 hover:border-gold"
              >
                Close
              </button>
              <a
                href={settings?.telegram_channel_url || 'https://t.me/sfcapitalfrx'}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-gold rounded-lg px-4 py-2 text-xs"
              >
                Contact via Telegram ↗
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
