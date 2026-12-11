import { serverEnv } from './env'
import { adminClient } from './supabase-server'
import { evaluateSignal } from './tracker'
import { fetchPrices } from './price-feed'
import { broadcastMilestone } from './broadcast'
import type { SignalRow } from './types'

export interface TrackerSummary {
  checked: number
  updated: number
  skipped?: string
  errors: string[]
}

/**
 * Loads open signals, fetches one batched price snapshot and advances TP/SL statuses.
 * Updates use optimistic concurrency (`status` must still equal the value we read), so two
 * overlapping cron runs can never double-apply a milestone or send duplicate Telegram messages.
 */
export async function runTracker(): Promise<TrackerSummary> {
  const env = serverEnv()
  const summary: TrackerSummary = { checked: 0, updated: 0, errors: [] }
  const db = adminClient()

  const { data, error } = await db
    .from('signals')
    .select('*')
    .is('closed_at', null)
    .in('status', ['ACTIVE', 'TP1_HIT', 'TP2_HIT'])
    .limit(200)
  if (error) {
    summary.errors.push(`load open signals: ${error.message}`)
    return summary
  }

  const open = (data ?? []) as SignalRow[]
  summary.checked = open.length
  if (open.length === 0) {
    summary.skipped = 'no open signals'
    return summary
  }
  if (!env.TWELVE_DATA_API_KEY) {
    summary.skipped = 'TWELVE_DATA_API_KEY not configured'
    return summary
  }

  let prices: Map<string, number>
  try {
    prices = await fetchPrices([...new Set(open.map((s) => s.pair))], env.TWELVE_DATA_API_KEY)
  } catch (err) {
    summary.errors.push(err instanceof Error ? err.message : String(err))
    return summary
  }

  for (const sig of open) {
    const price = prices.get(sig.pair)
    if (price === undefined) continue
    const result = evaluateSignal(sig, price)
    if (!result) continue

    const { data: updatedRows, error: updateError } = await db
      .from('signals')
      .update({
        status: result.status,
        pips_result: result.pipsResult,
        closed_at: result.closed ? new Date().toISOString() : null,
      })
      .eq('id', sig.id)
      .eq('status', sig.status)
      .is('closed_at', null)
      .select('id')

    if (updateError) {
      summary.errors.push(`update ${sig.id}: ${updateError.message}`)
      continue
    }
    if (!updatedRows || updatedRows.length === 0) continue // another run won the race

    summary.updated += 1
    await broadcastMilestone(sig, result.status, result.pipsResult)
  }
  return summary
}
