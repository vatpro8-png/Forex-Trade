'use client'

import type { PublicSignal } from '@/lib/types'
import { priceDecimals } from '@/lib/pips'

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  TP1_HIT: 'bg-bull/15 text-bull border-bull/40',
  TP2_HIT: 'bg-bull/15 text-bull border-bull/40',
  TP3_HIT: 'bg-gold/15 text-gold border-gold/50',
  SL_HIT: 'bg-bear/15 text-bear border-bear/40',
  CLOSED: 'bg-slate-500/15 text-slate-300 border-slate-500/40',
}

function Level({ label, value, pair, tone }: { label: string; value: number | null; pair: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-obsidian px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`font-mono text-sm font-semibold ${value === null ? 'text-gold-amber' : tone ?? 'text-white'}`}>
        {value === null ? '🔒 PREMIUM' : value.toFixed(priceDecimals(pair))}
      </div>
    </div>
  )
}

interface Props {
  signal: PublicSignal
  onUnlock: () => void
}

export default function SignalCard({ signal: s, onUnlock }: Props) {
  const buy = s.signal_type === 'BUY'
  const pips = s.pips_result
  const stages: Array<[string, boolean]> = [
    ['TP1', ['TP1_HIT', 'TP2_HIT', 'TP3_HIT'].includes(s.status)],
    ['TP2', ['TP2_HIT', 'TP3_HIT'].includes(s.status)],
    ['TP3', s.status === 'TP3_HIT'],
  ]

  return (
    <article className="space-y-3 rounded-xl border border-line bg-surface p-4 transition hover:border-gold/50">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-extrabold text-white">{s.pair}</h3>
          <span className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
            {s.timeframe}
          </span>
          {s.is_premium && (
            <span className="rounded border border-gold/40 bg-gold/10 px-1.5 py-0.5 text-[10px] font-bold text-gold">
              VIP
            </span>
          )}
        </div>
        <span
          className={`rounded-md px-2.5 py-1 text-xs font-extrabold ${
            buy ? 'bg-bull/15 text-bull' : 'bg-bear/15 text-bear'
          }`}
        >
          {buy ? '▲ BUY' : '▼ SELL'}
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Level label="Entry" value={s.entry_price} pair={s.pair} />
        <Level label="Stop Loss" value={s.stop_loss} pair={s.pair} tone="text-bear" />
        <Level label="TP1" value={s.tp1} pair={s.pair} tone="text-bull" />
        <Level label="TP2" value={s.tp2} pair={s.pair} tone="text-bull" />
        <Level label="TP3" value={s.tp3} pair={s.pair} tone="text-gold" />
      </div>

      <div className="flex items-center gap-2">
        {stages.map(([label, hit]) => (
          <span
            key={label}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              hit ? 'border-bull/50 bg-bull/15 text-bull' : 'border-line text-slate-500'
            }`}
          >
            {hit ? '✓ ' : ''}
            {label}
          </span>
        ))}
        <span className={`ml-auto rounded border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[s.status]}`}>
          {s.status.replace('_', ' ')}
        </span>
      </div>

      <footer className="flex items-center justify-between text-xs text-slate-500">
        <span>{new Date(s.created_at).toLocaleString()}</span>
        {s.status !== 'ACTIVE' && (
          <span className={`font-mono font-bold ${pips >= 0 ? 'text-bull' : 'text-bear'}`}>
            {pips > 0 ? '+' : ''}
            {pips} pips
          </span>
        )}
        {s.is_locked && (
          <button onClick={onUnlock} className="btn-gold rounded-md px-3 py-1 text-[11px]">
            Unlock VIP
          </button>
        )}
      </footer>
    </article>
  )
}
