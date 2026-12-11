import { NextResponse, after, type NextRequest } from 'next/server'
import { serverEnv } from '@/lib/env'
import { webhookSchema } from '@/lib/schema'
import { clientIp, isFresh, safeEqual } from '@/lib/security'
import {
  acquireIdempotencyLock,
  rateLimit,
  redisConfigFromEnv,
  releaseIdempotencyLock,
} from '@/lib/redis'
import { adminClient } from '@/lib/supabase-server'
import { broadcastNewSignal } from '@/lib/broadcast'
import type { SignalRow } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 16_384

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  let env
  try {
    env = serverEnv()
  } catch (err) {
    console.error('[webhook] misconfigured environment:', err instanceof Error ? err.message : err)
    return reply(500, { status: 'error', message: 'Server misconfigured' })
  }
  const redis = redisConfigFromEnv(env)

  // 1. Rate limit per IP (fails open if Redis is down)
  const rl = await rateLimit(redis, `sf:rl:webhook:${clientIp(req.headers)}`, 60, 60)
  if (!rl.allowed) return reply(429, { status: 'error', message: 'Too many requests' })

  // 2. Bounded body + JSON parse
  const raw = await req.text()
  if (raw.length > MAX_BODY_BYTES) return reply(413, { status: 'error', message: 'Payload too large' })
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(400, { status: 'error', message: 'Invalid JSON' })
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return reply(400, { status: 'error', message: 'Payload must be a JSON object' })
  }

  // 3. Authenticate BEFORE revealing any validation detail (constant-time compare)
  const token = (body as { token?: unknown }).token
  if (typeof token !== 'string' || !safeEqual(token, env.WEBHOOK_SECRET)) {
    return reply(401, { status: 'error', message: 'Unauthorized' })
  }

  // 4. Strict schema validation
  const parsed = webhookSchema.safeParse(body)
  if (!parsed.success) {
    return reply(400, {
      status: 'error',
      message: 'Validation failed',
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    })
  }
  const p = parsed.data

  // 5. Anti-replay (|now - timestamp| <= 15s)
  if (!isFresh(p.timestamp)) {
    return reply(400, { status: 'error', message: 'Stale or invalid timestamp (max skew 15s)' })
  }

  // 6. Idempotency lock: atomic SET NX EX 86400
  const lock = await acquireIdempotencyLock(redis, p.idempotency_key)
  if (lock === 'duplicate') {
    return reply(200, { status: 'duplicate', message: 'Duplicate ignored' })
  }
  if (lock === 'unavailable') {
    console.warn('[webhook] Redis unavailable; relying on DB UNIQUE(idempotency_key)')
  }

  // 7. Persist
  const { data, error } = await adminClient()
    .from('signals')
    .insert({
      idempotency_key: p.idempotency_key,
      pair: p.pair,
      signal_type: p.side,
      timeframe: p.tf,
      entry_price: p.entry,
      stop_loss: p.sl,
      tp1: p.tp1,
      tp2: p.tp2 ?? null,
      tp3: p.tp3 ?? null,
      is_premium: p.is_premium,
    })
    .select('*')
    .single<SignalRow>()

  if (error || !data) {
    if (error?.code === '23505') {
      return reply(200, { status: 'duplicate', message: 'Duplicate ignored' })
    }
    console.error('[webhook] insert failed:', error?.message)
    await releaseIdempotencyLock(redis, p.idempotency_key) // let TradingView's retry through
    return reply(503, { status: 'error', message: 'Storage unavailable, retry later' })
  }

  // 8. Respond immediately (TradingView times out at ~3s); broadcast after the response
  after(() => broadcastNewSignal(data))

  return reply(201, { status: 'accepted', id: data.id })
}

export function GET() {
  return reply(405, { status: 'error', message: 'Method not allowed' })
}
