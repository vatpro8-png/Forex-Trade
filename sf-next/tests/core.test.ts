import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskSignal, profileHasPremium } from '../src/lib/masking'
import { evaluateSignal } from '../src/lib/tracker'
import { pipsBetween, pipSize } from '../src/lib/pips'
import { escapeHtml, formatSignalMessage, sendTelegram } from '../src/lib/telegram'
import { acquireIdempotencyLock, rateLimit } from '../src/lib/redis'
import { toTwelveSymbol, fetchPrices } from '../src/lib/price-feed'
import type { SignalRow } from '../src/lib/types'

const base: SignalRow = {
  id: '11111111-1111-1111-1111-111111111111',
  idempotency_key: 'XAUUSD_15_1_BUY',
  pair: 'XAUUSD',
  signal_type: 'BUY',
  timeframe: '15m',
  entry_price: 2650.5,
  stop_loss: 2642,
  tp1: 2658,
  tp2: 2665,
  tp3: 2675,
  status: 'ACTIVE',
  pips_result: 0,
  is_premium: true,
  telegram_message_id: 99,
  created_at: '2026-01-01T00:00:00Z',
  closed_at: null,
}

test('maskSignal hides every price level and internal keys from non-premium viewers', () => {
  const m = maskSignal(base, false)
  assert.equal(m.is_locked, true)
  for (const k of ['entry_price', 'stop_loss', 'tp1', 'tp2', 'tp3'] as const) assert.equal(m[k], null)
  assert.equal('idempotency_key' in m, false)
  assert.equal('telegram_message_id' in m, false)
  assert.equal(JSON.stringify(m).includes('2650.5'), false)
})

test('maskSignal reveals premium rows to premium viewers and never masks free rows', () => {
  assert.equal(maskSignal(base, true).entry_price, 2650.5)
  assert.equal(maskSignal({ ...base, is_premium: false }, false).entry_price, 2650.5)
})

test('profileHasPremium: tiers, expiry and admin', () => {
  const now = Date.parse('2026-06-01T00:00:00Z')
  assert.equal(profileHasPremium(null, now), false)
  assert.equal(profileHasPremium({ role: 'USER', membership_tier: 'FREE', subscription_expires_at: null }, now), false)
  assert.equal(profileHasPremium({ role: 'USER', membership_tier: 'PREMIUM', subscription_expires_at: null }, now), true)
  assert.equal(
    profileHasPremium({ role: 'USER', membership_tier: 'PREMIUM', subscription_expires_at: '2026-05-31T00:00:00Z' }, now),
    false,
  )
  assert.equal(
    profileHasPremium({ role: 'USER', membership_tier: 'PREMIUM', subscription_expires_at: '2026-06-02T00:00:00Z' }, now),
    true,
  )
  assert.equal(profileHasPremium({ role: 'ADMIN', membership_tier: 'FREE', subscription_expires_at: null }, now), true)
})

test('pips use instrument-specific pip sizes', () => {
  assert.equal(pipSize('XAUUSD'), 0.1)
  assert.equal(pipSize('USDJPY'), 0.01)
  assert.equal(pipSize('EURUSD'), 0.0001)
  assert.equal(pipsBetween('XAUUSD', 'BUY', 2650.5, 2658), 75)
  assert.equal(pipsBetween('EURUSD', 'SELL', 1.1, 1.095), 50)
  assert.equal(pipsBetween('XAUUSD', 'BUY', 2650.5, 2642), -85)
})

test('tracker: BUY progresses TP1 -> TP2 -> TP3 and closes on the final target', () => {
  assert.equal(evaluateSignal(base, 2655), null)
  const t1 = evaluateSignal(base, 2658.2)
  assert.deepEqual(t1, { status: 'TP1_HIT', pipsResult: 75, closed: false })
  const t2 = evaluateSignal({ ...base, status: 'TP1_HIT' }, 2665.1)
  assert.deepEqual(t2, { status: 'TP2_HIT', pipsResult: 145, closed: false })
  const t3 = evaluateSignal({ ...base, status: 'TP2_HIT' }, 2680)
  assert.deepEqual(t3, { status: 'TP3_HIT', pipsResult: 245, closed: true })
})

test('tracker: a gap straight to TP3 skips intermediate statuses; statuses never go backwards', () => {
  assert.equal(evaluateSignal(base, 2680)?.status, 'TP3_HIT')
  assert.equal(evaluateSignal({ ...base, status: 'TP2_HIT' }, 2658.2), null)
})

test('tracker: SL has priority, is terminal, and records negative pips', () => {
  assert.deepEqual(evaluateSignal(base, 2641), { status: 'SL_HIT', pipsResult: -85, closed: true })
  assert.equal(evaluateSignal({ ...base, status: 'TP1_HIT' }, 2641)?.status, 'SL_HIT')
  assert.equal(evaluateSignal({ ...base, closed_at: '2026-01-02T00:00:00Z' }, 2641), null)
})

test('tracker: SELL direction and signals without tp2/tp3 close at TP1', () => {
  const sell: SignalRow = { ...base, signal_type: 'SELL', entry_price: 2650, stop_loss: 2660, tp1: 2640, tp2: 2630, tp3: 2620 }
  assert.equal(evaluateSignal(sell, 2639)?.status, 'TP1_HIT')
  assert.equal(evaluateSignal(sell, 2661)?.status, 'SL_HIT')
  const single: SignalRow = { ...base, tp2: null, tp3: null }
  assert.deepEqual(evaluateSignal(single, 2659), { status: 'TP1_HIT', pipsResult: 75, closed: true })
})

test('telegram: HTML is escaped in signal messages', () => {
  assert.equal(escapeHtml('<b>&"x"</b>'), '&lt;b&gt;&amp;&quot;x&quot;&lt;/b&gt;')
  const msg = formatSignalMessage({ ...base, pair: 'XAU<script>' as string }, 'https://x.test/?a=1&b=2')
  assert.equal(msg.includes('<script>'), false)
  assert.equal(msg.includes('&amp;b=2'), true)
})

function fakeResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

test('telegram: retries 5xx with exponential backoff then succeeds', async () => {
  let calls = 0
  const delays: number[] = []
  const id = await sendTelegram(
    { token: 't', chatId: 'c', text: 'hi' },
    {
      fetchImpl: (async () => {
        calls += 1
        return calls < 3
          ? fakeResponse(502, { ok: false, description: 'bad gateway' })
          : fakeResponse(200, { ok: true, result: { message_id: 42 } })
      }) as unknown as typeof fetch,
      sleep: async (ms) => void delays.push(ms),
    },
  )
  assert.equal(id, 42)
  assert.equal(calls, 3)
  assert.equal(delays.length, 2)
  assert.ok(delays[1] > delays[0])
})

test('telegram: honours 429 retry_after and fails fast on permanent 4xx', async () => {
  const delays: number[] = []
  let n = 0
  await sendTelegram(
    { token: 't', chatId: 'c', text: 'hi' },
    {
      fetchImpl: (async () => {
        n += 1
        return n === 1
          ? fakeResponse(429, { ok: false, parameters: { retry_after: 2 } })
          : fakeResponse(200, { ok: true, result: { message_id: 7 } })
      }) as unknown as typeof fetch,
      sleep: async (ms) => void delays.push(ms),
    },
  )
  assert.deepEqual(delays, [2000])

  let calls = 0
  await assert.rejects(
    sendTelegram(
      { token: 't', chatId: 'bad', text: 'hi' },
      {
        fetchImpl: (async () => {
          calls += 1
          return fakeResponse(400, { ok: false, description: 'chat not found' })
        }) as unknown as typeof fetch,
        sleep: async () => {},
      },
    ),
    /chat not found/,
  )
  assert.equal(calls, 1)
})

test('redis: SET NX EX lock distinguishes acquired / duplicate / unavailable', async () => {
  const cfg = { url: 'https://r.test', token: 'tok' }
  let sent: unknown
  const ok = (async (_u: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string)
    return fakeResponse(200, { result: 'OK' })
  }) as unknown as typeof fetch
  assert.equal(await acquireIdempotencyLock(cfg, 'K1', 86400, ok), 'acquired')
  assert.deepEqual(sent, ['SET', 'sf:idem:K1', '1', 'NX', 'EX', 86400])
  assert.equal(await acquireIdempotencyLock(cfg, 'K1', 86400, (async () => fakeResponse(200, { result: null })) as unknown as typeof fetch), 'duplicate')
  assert.equal(await acquireIdempotencyLock(cfg, 'K1', 86400, (async () => { throw new Error('down') }) as unknown as typeof fetch), 'unavailable')
  assert.equal(await acquireIdempotencyLock(null, 'K1'), 'unavailable')
})

test('redis: rate limiter blocks above the limit and fails open on errors', async () => {
  const cfg = { url: 'https://r.test', token: 'tok' }
  const at = (count: number) => (async () => fakeResponse(200, [{ result: count }, { result: 1 }])) as unknown as typeof fetch
  assert.equal((await rateLimit(cfg, 'b', 60, 60, at(60))).allowed, true)
  assert.equal((await rateLimit(cfg, 'b', 60, 60, at(61))).allowed, false)
  assert.equal((await rateLimit(cfg, 'b', 60, 60, (async () => { throw new Error('x') }) as unknown as typeof fetch)).allowed, true)
})

test('price feed: symbol mapping and single / batched response parsing', async () => {
  assert.equal(toTwelveSymbol('XAUUSD'), 'XAU/USD')
  assert.equal(toTwelveSymbol('EURUSD'), 'EUR/USD')
  assert.equal(toTwelveSymbol('USOIL'), 'WTI/USD')
  assert.equal(toTwelveSymbol('???'), null)

  const single = await fetchPrices(['XAUUSD'], 'k', (async () => fakeResponse(200, { price: '2651.25' })) as unknown as typeof fetch)
  assert.equal(single.get('XAUUSD'), 2651.25)

  const multi = await fetchPrices(
    ['XAUUSD', 'EURUSD'],
    'k',
    (async () => fakeResponse(200, { 'XAU/USD': { price: '2651.25' }, 'EUR/USD': { price: '1.0850' } })) as unknown as typeof fetch,
  )
  assert.equal(multi.get('EURUSD'), 1.085)

  await assert.rejects(
    fetchPrices(['XAUUSD'], 'k', (async () => fakeResponse(200, { status: 'error', message: 'rate limit' })) as unknown as typeof fetch),
    /rate limit/,
  )
})
