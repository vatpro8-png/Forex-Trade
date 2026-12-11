import type { PublicSignal, SignalRow } from './types'

/**
 * Server-side masking. Premium rows lose every price level unless the viewer has
 * premium access. idempotency_key and telegram_message_id are never exposed.
 */
export function maskSignal(row: SignalRow, hasPremiumAccess: boolean): PublicSignal {
  const locked = row.is_premium && !hasPremiumAccess
  return {
    id: row.id,
    pair: row.pair,
    signal_type: row.signal_type,
    timeframe: row.timeframe,
    entry_price: locked ? null : row.entry_price,
    stop_loss: locked ? null : row.stop_loss,
    tp1: locked ? null : row.tp1,
    tp2: locked ? null : row.tp2,
    tp3: locked ? null : row.tp3,
    status: row.status,
    pips_result: row.pips_result,
    is_premium: row.is_premium,
    is_locked: locked,
    created_at: row.created_at,
    closed_at: row.closed_at,
  }
}

export interface ProfileAccess {
  role: 'USER' | 'ADMIN'
  membership_tier: 'FREE' | 'PREMIUM'
  subscription_expires_at: string | null
}

/** Mirrors the SQL function public.has_premium_access(). */
export function profileHasPremium(p: ProfileAccess | null, now: number = Date.now()): boolean {
  if (!p) return false
  if (p.role === 'ADMIN') return true
  if (p.membership_tier !== 'PREMIUM') return false
  if (!p.subscription_expires_at) return true
  return new Date(p.subscription_expires_at).getTime() > now
}
