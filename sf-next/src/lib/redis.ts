/**
 * Minimal Upstash Redis REST client (no SDK dependency, edge/serverless friendly).
 * Docs: https://upstash.com/docs/redis/features/restapi
 */

export interface RedisConfig {
  url: string
  token: string
}

export function redisConfigFromEnv(env: {
  UPSTASH_REDIS_REST_URL?: string
  UPSTASH_REDIS_REST_TOKEN?: string
}): RedisConfig | null {
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) return null
  return { url: env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, ''), token: env.UPSTASH_REDIS_REST_TOKEN }
}

type Fetch = typeof fetch

async function command(cfg: RedisConfig, args: (string | number)[], f: Fetch): Promise<unknown> {
  const res = await f(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(2500),
  })
  if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`)
  const json = (await res.json()) as { result?: unknown; error?: string }
  if (json.error) throw new Error(`Upstash error: ${json.error}`)
  return json.result
}

export type LockResult = 'acquired' | 'duplicate' | 'unavailable'

/**
 * Atomic `SET key 1 NX EX 86400`.
 *  - acquired:    first time we have seen this key
 *  - duplicate:   key already exists, caller must NOT publish or write anything
 *  - unavailable: Redis unreachable; the caller falls back to the DB UNIQUE constraint
 */
export async function acquireIdempotencyLock(
  cfg: RedisConfig | null,
  key: string,
  ttlSeconds = 86_400,
  f: Fetch = fetch,
): Promise<LockResult> {
  if (!cfg) return 'unavailable'
  try {
    const result = await command(cfg, ['SET', `sf:idem:${key}`, '1', 'NX', 'EX', ttlSeconds], f)
    return result === 'OK' ? 'acquired' : 'duplicate'
  } catch (err) {
    console.error('[redis] idempotency lock failed:', err instanceof Error ? err.message : err)
    return 'unavailable'
  }
}

/** Releases the lock so a TradingView retry can succeed after a downstream failure. */
export async function releaseIdempotencyLock(cfg: RedisConfig | null, key: string, f: Fetch = fetch): Promise<void> {
  if (!cfg) return
  try {
    await command(cfg, ['DEL', `sf:idem:${key}`], f)
  } catch (err) {
    console.error('[redis] lock release failed:', err instanceof Error ? err.message : err)
  }
}

/** Fixed-window rate limiter. Fails open if Redis is unavailable (the secret check still protects the endpoint). */
export async function rateLimit(
  cfg: RedisConfig | null,
  bucket: string,
  limit: number,
  windowSeconds: number,
  f: Fetch = fetch,
): Promise<{ allowed: boolean; count: number }> {
  if (!cfg) return { allowed: true, count: 0 }
  try {
    const res = await f(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['INCR', bucket],
        ['EXPIRE', bucket, windowSeconds, 'NX'],
      ]),
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`)
    const rows = (await res.json()) as Array<{ result?: number }>
    const count = Number(rows?.[0]?.result ?? 0)
    return { allowed: count <= limit, count }
  } catch (err) {
    console.error('[redis] rate limit failed:', err instanceof Error ? err.message : err)
    return { allowed: true, count: 0 }
  }
}
