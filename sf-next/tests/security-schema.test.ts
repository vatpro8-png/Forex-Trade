import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isFresh, normalizeTimestampMs, safeEqual, bearerToken } from '../src/lib/security'
import { webhookSchema, normalizeTimeframe } from '../src/lib/schema'

const now = 1_734_000_001_200

test('safeEqual: equal, different, and different-length strings', () => {
  assert.equal(safeEqual('abc-secret', 'abc-secret'), true)
  assert.equal(safeEqual('abc-secret', 'abc-secreT'), false)
  assert.equal(safeEqual('short', 'a-much-longer-value'), false)
  assert.equal(safeEqual('', ''), true)
})

test('isFresh: enforces the 15 second window in both directions', () => {
  assert.equal(isFresh(now, now), true)
  assert.equal(isFresh(now - 15_000, now), true)
  assert.equal(isFresh(now - 15_001, now), false)
  assert.equal(isFresh(now + 15_001, now), false)
  assert.equal(isFresh(Number.NaN, now), false)
})

test('timestamps in seconds are normalised to milliseconds', () => {
  assert.equal(normalizeTimestampMs(1_734_000_001), 1_734_000_001_000)
  assert.equal(isFresh(1_734_000_001, now), true)
})

test('bearerToken parsing', () => {
  assert.equal(bearerToken(new Headers({ authorization: 'Bearer abc.def' })), 'abc.def')
  assert.equal(bearerToken(new Headers({ authorization: 'Basic abc' })), null)
  assert.equal(bearerToken(new Headers()), null)
})

test('normalizeTimeframe maps TradingView and human formats', () => {
  assert.equal(normalizeTimeframe('15M'), '15m')
  assert.equal(normalizeTimeframe('15'), '15m')
  assert.equal(normalizeTimeframe('60'), '1H')
  assert.equal(normalizeTimeframe('240'), '4H')
  assert.equal(normalizeTimeframe('1h'), '1H')
  assert.equal(normalizeTimeframe('4H'), '4H')
  assert.equal(normalizeTimeframe('D'), '1D')
  assert.equal(normalizeTimeframe('abc'), null)
})

const valid = {
  token: 'x'.repeat(20),
  idempotency_key: 'XAUUSD_15_1734000000_BUY',
  timestamp: now,
  pair: 'XAU/USD',
  side: 'buy',
  tf: '15M',
  entry: 2650.5,
  sl: 2642,
  tp1: 2658,
  tp2: 2665,
  tp3: 2675,
  is_premium: true,
}

test('webhookSchema accepts the documented payload and normalises it', () => {
  const r = webhookSchema.safeParse(valid)
  assert.equal(r.success, true)
  if (r.success) {
    assert.equal(r.data.pair, 'XAUUSD')
    assert.equal(r.data.side, 'BUY')
    assert.equal(r.data.tf, '15m')
    assert.equal(r.data.tp3, 2675)
  }
})

test('webhookSchema: string numbers are coerced, is_premium defaults to true', () => {
  const { is_premium: _drop, ...rest } = valid
  void _drop
  const r = webhookSchema.safeParse({ ...rest, entry: '2650.50', sl: '2642', tp1: '2658', tp2: '', tp3: null })
  assert.equal(r.success, true)
  if (r.success) {
    assert.equal(r.data.entry, 2650.5)
    assert.equal(r.data.tp2, undefined)
    assert.equal(r.data.is_premium, true)
  }
})

test('webhookSchema rejects wrong side, bad prices and misordered levels', () => {
  assert.equal(webhookSchema.safeParse({ ...valid, side: 'HOLD' }).success, false)
  assert.equal(webhookSchema.safeParse({ ...valid, entry: -1 }).success, false)
  assert.equal(webhookSchema.safeParse({ ...valid, entry: 'abc' }).success, false)
  assert.equal(webhookSchema.safeParse({ ...valid, sl: 2700 }).success, false) // BUY with sl above entry
  assert.equal(webhookSchema.safeParse({ ...valid, tp2: 2655 }).success, false) // tp2 below tp1
  assert.equal(webhookSchema.safeParse({ ...valid, tp2: undefined, tp3: 2675 }).success, false)
  assert.equal(webhookSchema.safeParse({ ...valid, idempotency_key: 'bad key!' }).success, false)
})

test('webhookSchema validates SELL ordering', () => {
  const sell = { ...valid, side: 'SELL', entry: 2650, sl: 2660, tp1: 2640, tp2: 2630, tp3: 2620 }
  assert.equal(webhookSchema.safeParse(sell).success, true)
  assert.equal(webhookSchema.safeParse({ ...sell, sl: 2640 }).success, false)
})
