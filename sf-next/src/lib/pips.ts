import type { Side } from './types'

/** Pip size per instrument (industry convention). */
export function pipSize(pair: string): number {
  const p = pair.toUpperCase()
  if (p.startsWith('XAU')) return 0.1
  if (p.startsWith('XAG')) return 0.01
  if (p.startsWith('BTC') || p.startsWith('ETH')) return 1
  if (p.endsWith('OIL')) return 0.01
  if (p.endsWith('JPY')) return 0.01
  return 0.0001
}

/** Display precision per instrument. */
export function priceDecimals(pair: string): number {
  const p = pair.toUpperCase()
  if (p.endsWith('JPY')) return 3
  if (p.startsWith('XAU') || p.startsWith('BTC') || p.startsWith('ETH') || p.endsWith('OIL')) return 2
  if (p.startsWith('XAG')) return 3
  return 5
}

/** Signed pips from `from` to `to`, positive when the move favours the trade direction. */
export function pipsBetween(pair: string, side: Side, from: number, to: number): number {
  const raw = side === 'BUY' ? to - from : from - to
  return Math.round((raw / pipSize(pair)) * 10) / 10
}
