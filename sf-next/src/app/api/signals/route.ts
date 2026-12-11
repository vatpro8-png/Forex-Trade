import { NextResponse, type NextRequest } from 'next/server'
import { adminClient, resolveViewer } from '@/lib/supabase-server'
import { maskSignal } from '@/lib/masking'
import type { SignalRow } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLUMNS =
  'id, idempotency_key, pair, signal_type, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, pips_result, is_premium, telegram_message_id, created_at, closed_at'

/**
 * Returns the signal feed. Premium price levels are removed on the server for
 * anonymous and FREE viewers, so they never appear in the network tab.
 */
export async function GET(req: NextRequest) {
  let viewer
  let db
  try {
    db = adminClient()
    viewer = await resolveViewer(req.headers)
  } catch (err) {
    console.error('[signals] environment error:', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'Server environment not configured' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const { data, error } = await db
    .from('signals')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    console.error('[signals] query failed:', error.message)
    return NextResponse.json(
      { error: 'Unable to load signals' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const signals = ((data ?? []) as SignalRow[]).map((row) => maskSignal(row, viewer.hasPremium))
  return NextResponse.json(
    {
      signals,
      viewer: {
        authenticated: viewer.userId !== null,
        premium: viewer.hasPremium,
        isAdmin: viewer.isAdmin,
      },
    },
    { headers: { 'Cache-Control': 'private, no-store', Vary: 'Authorization' } },
  )
}
