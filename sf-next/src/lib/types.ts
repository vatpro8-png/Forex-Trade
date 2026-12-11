export type Side = 'BUY' | 'SELL'

export type SignalStatus = 'ACTIVE' | 'TP1_HIT' | 'TP2_HIT' | 'TP3_HIT' | 'SL_HIT' | 'CLOSED'

export interface SignalRow {
  id: string
  idempotency_key: string
  pair: string
  signal_type: Side
  timeframe: string
  entry_price: number
  stop_loss: number
  tp1: number
  tp2: number | null
  tp3: number | null
  status: SignalStatus
  pips_result: number
  is_premium: boolean
  telegram_message_id: number | null
  created_at: string
  closed_at: string | null
}

/** Shape returned to browsers. Premium price fields become null for non-premium viewers. */
export interface PublicSignal {
  id: string
  pair: string
  signal_type: Side
  timeframe: string
  entry_price: number | null
  stop_loss: number | null
  tp1: number | null
  tp2: number | null
  tp3: number | null
  status: SignalStatus
  pips_result: number
  is_premium: boolean
  is_locked: boolean
  created_at: string
  closed_at: string | null
}
