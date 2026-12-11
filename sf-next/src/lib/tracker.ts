import type { SignalRow, SignalStatus } from './types'
import { pipsBetween } from './pips'

export interface TrackerResult {
  status: SignalStatus
  pipsResult: number
  closed: boolean
}

const STAGE: Record<string, number> = { ACTIVE: 0, TP1_HIT: 1, TP2_HIT: 2, TP3_HIT: 3 }

/**
 * Evaluates one open signal against a market price snapshot.
 * Returns null when nothing changed. Statuses only ever move forward.
 *
 * Rules:
 *  - SL touched                    -> SL_HIT (terminal). Pips are measured entry -> SL (negative).
 *    No break-even is assumed after TP1; a later SL touch is recorded honestly as SL_HIT.
 *  - highest defined target hit    -> terminal (closed_at set)
 *  - otherwise                     -> advance to the highest TP reached
 */
export function evaluateSignal(sig: SignalRow, price: number): TrackerResult | null {
  if (sig.closed_at || !(sig.status in STAGE)) return null
  if (!Number.isFinite(price) || price <= 0) return null

  const buy = sig.signal_type === 'BUY'
  const reached = (level: number | null) => level !== null && (buy ? price >= level : price <= level)

  if (buy ? price <= sig.stop_loss : price >= sig.stop_loss) {
    return {
      status: 'SL_HIT',
      pipsResult: pipsBetween(sig.pair, sig.signal_type, sig.entry_price, sig.stop_loss),
      closed: true,
    }
  }

  let stage = 0
  let level = sig.entry_price
  if (reached(sig.tp1)) {
    stage = 1
    level = sig.tp1
  }
  if (reached(sig.tp2)) {
    stage = 2
    level = sig.tp2 as number
  }
  if (reached(sig.tp3)) {
    stage = 3
    level = sig.tp3 as number
  }

  const current = STAGE[sig.status]
  if (stage <= current) return null

  const finalStage = sig.tp3 !== null ? 3 : sig.tp2 !== null ? 2 : 1
  const status = (['ACTIVE', 'TP1_HIT', 'TP2_HIT', 'TP3_HIT'] as const)[stage]
  return {
    status,
    pipsResult: pipsBetween(sig.pair, sig.signal_type, sig.entry_price, level),
    closed: stage >= finalStage,
  }
}
