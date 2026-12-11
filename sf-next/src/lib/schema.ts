import { z } from 'zod'

/** Converts "15", "15M", "15m", "60", "1h", "4H", "D" into the DB convention: 15m / 1H / 4H / 1D. */
export function normalizeTimeframe(input: string): string | null {
  const raw = input.trim()
  if (/^\d+$/.test(raw)) {
    const n = Number(raw)
    if (n <= 0) return null
    if (n < 60) return `${n}m`
    if (n % 1440 === 0) return `${n / 1440}D`
    if (n % 60 === 0) return `${n / 60}H`
    return `${n}m`
  }
  const m = /^(\d*)\s*([mMhHdDwW])$/.exec(raw)
  if (!m) return null
  const n = m[1] === '' ? 1 : Number(m[1])
  if (n <= 0) return null
  const unit = m[2].toLowerCase()
  if (unit === 'm') return `${n}m`
  return `${n}${unit.toUpperCase()}`
}

const price = z.coerce.number().refine((n) => Number.isFinite(n) && n > 0, 'must be a positive number')

const optionalPrice = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : v),
  price.optional(),
)

const booleanish = z.preprocess((v) => {
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase()
    if (s === 'true') return true
    if (s === 'false') return false
  }
  return v
}, z.boolean())

export const webhookSchema = z
  .object({
    token: z.string().min(1).max(256),
    idempotency_key: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_.:-]+$/, 'only letters, digits and _ . : - are allowed'),
    timestamp: z.coerce.number().int().positive(),
    pair: z
      .string()
      .trim()
      .transform((s) => s.replace(/[/\s]/g, '').toUpperCase())
      .pipe(z.string().regex(/^[A-Z0-9]{3,12}$/, 'invalid instrument symbol')),
    side: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase())
      .pipe(z.enum(['BUY', 'SELL'])),
    tf: z
      .string()
      .trim()
      .min(1)
      .max(8)
      .transform((s, ctx) => {
        const tf = normalizeTimeframe(s)
        if (!tf) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid timeframe' })
          return z.NEVER
        }
        return tf
      }),
    entry: price,
    sl: price,
    tp1: price,
    tp2: optionalPrice,
    tp3: optionalPrice,
    is_premium: booleanish.default(true),
  })
  .superRefine((d, ctx) => {
    const targets = [d.tp1, d.tp2, d.tp3].filter((v): v is number => v !== undefined)
    const buy = d.side === 'BUY'
    const ordered = buy
      ? d.sl < d.entry && d.entry < targets[0] && targets.every((t, i) => i === 0 || t > targets[i - 1])
      : d.sl > d.entry && d.entry > targets[0] && targets.every((t, i) => i === 0 || t < targets[i - 1])
    if (!ordered) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: buy
          ? 'BUY requires sl < entry < tp1 < tp2 < tp3'
          : 'SELL requires sl > entry > tp1 > tp2 > tp3',
      })
    }
    if (d.tp3 !== undefined && d.tp2 === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tp3'], message: 'tp3 requires tp2' })
    }
  })

export type WebhookPayload = z.infer<typeof webhookSchema>
