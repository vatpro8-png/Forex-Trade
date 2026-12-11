import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Constant-time string comparison. Both inputs are hashed first so the buffers are
 * always the same length (timingSafeEqual throws on unequal lengths, and an early
 * length check would itself leak the secret's length).
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest()
  const hb = createHash('sha256').update(b, 'utf8').digest()
  return timingSafeEqual(ha, hb)
}

/** Accepts Unix seconds or milliseconds and returns milliseconds. */
export function normalizeTimestampMs(ts: number): number {
  return ts < 1e11 ? ts * 1000 : ts
}

export const MAX_CLOCK_SKEW_MS = 15_000

/** Anti-replay: |server_now - payload.timestamp| must be within 15 seconds. */
export function isFresh(ts: number, now: number = Date.now(), maxSkewMs: number = MAX_CLOCK_SKEW_MS): boolean {
  if (!Number.isFinite(ts)) return false
  return Math.abs(now - normalizeTimestampMs(ts)) <= maxSkewMs
}

/** Best-effort client IP behind Vercel / Cloudflare proxies. */
export function clientIp(headers: Headers): string {
  const fwd = headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim().slice(0, 64)
  return (headers.get('cf-connecting-ip') || headers.get('x-real-ip') || 'unknown').slice(0, 64)
}

/** Extracts a Bearer token from an Authorization header. */
export function bearerToken(headers: Headers): string | null {
  const h = headers.get('authorization') || ''
  if (!h.toLowerCase().startsWith('bearer ')) return null
  const t = h.slice(7).trim()
  return t || null
}
