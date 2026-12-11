/** Maps platform symbols to Twelve Data symbols. Returns null when unsupported. */
export function toTwelveSymbol(pair: string): string | null {
  const p = pair.toUpperCase()
  if (p === 'USOIL' || p === 'WTI') return 'WTI/USD'
  if (p === 'UKOIL' || p === 'BRENT') return 'BRENT/USD'
  if (/^[A-Z]{6}$/.test(p)) return `${p.slice(0, 3)}/${p.slice(3)}`
  return null
}

type Fetch = typeof fetch

/**
 * Fetches the latest price for each pair in ONE batched request.
 * Twelve Data free tier: 8 req/min, 800 credits/day (each symbol costs a credit),
 * so the tracker only calls this when open signals exist.
 */
export async function fetchPrices(
  pairs: string[],
  apiKey: string,
  f: Fetch = fetch,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const bySymbol = new Map<string, string>()
  for (const pair of pairs) {
    const sym = toTwelveSymbol(pair)
    if (sym) bySymbol.set(sym, pair)
    else console.warn(`[price-feed] unsupported pair skipped: ${pair}`)
  }
  if (bySymbol.size === 0) return out

  const symbols = [...bySymbol.keys()]
  const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(symbols.join(','))}&apikey=${encodeURIComponent(apiKey)}`
  const res = await f(url, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Twelve Data HTTP ${res.status}`)
  const json = (await res.json()) as Record<string, unknown>

  const readPrice = (v: unknown): number | null => {
    const raw = (v as { price?: string | number } | undefined)?.price
    const n = typeof raw === 'string' ? Number(raw) : raw
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
  }

  if (symbols.length === 1) {
    if ((json as { status?: string }).status === 'error') {
      throw new Error(`Twelve Data: ${(json as { message?: string }).message ?? 'error'}`)
    }
    const n = readPrice(json)
    if (n !== null) out.set(bySymbol.get(symbols[0]) as string, n)
    return out
  }

  for (const sym of symbols) {
    const n = readPrice(json[sym])
    if (n !== null) out.set(bySymbol.get(sym) as string, n)
  }
  return out
}
