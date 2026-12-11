import { NextResponse, type NextRequest } from 'next/server'
import { serverEnv } from '@/lib/env'
import { bearerToken, safeEqual } from '@/lib/security'
import { runTracker } from '@/lib/tracker-job'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

async function handle(req: NextRequest) {
  let env
  try {
    env = serverEnv()
  } catch (err) {
    console.error('[cron] environment error:', err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: 'Server environment not configured' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  const token = bearerToken(req.headers)
  if (!token || !safeEqual(token, env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
  }
  const summary = await runTracker()
  return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } })
}

export const GET = handle
export const POST = handle
