import { priceDecimals } from './pips'
import type { SignalRow } from './types'

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function fmt(pair: string, n: number | null): string {
  return n === null || n === undefined ? '—' : n.toFixed(priceDecimals(pair))
}

export function formatSignalMessage(s: SignalRow, siteUrl?: string): string {
  const icon = s.signal_type === 'BUY' ? '🟢' : '🔴'
  const lines = [
    '<b>⚡ SF CAPITAL FX — NEW SIGNAL</b>',
    '',
    `<b>${escapeHtml(s.pair)}</b> · ${escapeHtml(s.timeframe)} · <b>${escapeHtml(s.signal_type)}</b> ${icon}`,
    '',
    `📍 Entry: <code>${fmt(s.pair, s.entry_price)}</code>`,
    `🛑 Stop Loss: <code>${fmt(s.pair, s.stop_loss)}</code>`,
    `🎯 TP1: <code>${fmt(s.pair, s.tp1)}</code>`,
  ]
  if (s.tp2 !== null) lines.push(`🎯 TP2: <code>${fmt(s.pair, s.tp2)}</code>`)
  if (s.tp3 !== null) lines.push(`🎯 TP3: <code>${fmt(s.pair, s.tp3)}</code>`)
  lines.push('', '⚠️ Risk max 1–2% per trade. Educational signal, not investment advice.')
  if (siteUrl) lines.push(`🌐 ${escapeHtml(siteUrl)}`)
  return lines.join('\n')
}

export function formatMilestoneMessage(s: SignalRow, status: string, pips: number): string {
  const label: Record<string, string> = {
    TP1_HIT: '✅ TP1 HIT',
    TP2_HIT: '✅✅ TP2 HIT',
    TP3_HIT: '🏆 TP3 HIT — full target reached',
    SL_HIT: '❌ STOP LOSS HIT',
  }
  const sign = pips > 0 ? '+' : ''
  return [
    `<b>${escapeHtml(label[status] ?? status)}</b>`,
    `<b>${escapeHtml(s.pair)}</b> · ${escapeHtml(s.signal_type)} · ${escapeHtml(s.timeframe)}`,
    `Result: <b>${sign}${pips} pips</b>`,
  ].join('\n')
}

export interface TelegramOptions {
  token: string
  chatId: string
  text: string
  replyToMessageId?: number | null
}

interface RetryDeps {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  maxAttempts?: number
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Sends an HTML Telegram message with exponential backoff.
 * Retries network errors, HTTP 429 (honouring retry_after) and 5xx. Other 4xx fail fast.
 * Returns the Telegram message_id.
 */
export async function sendTelegram(opts: TelegramOptions, deps: RetryDeps = {}): Promise<number> {
  const f = deps.fetchImpl ?? fetch
  const sleep = deps.sleep ?? defaultSleep
  const maxAttempts = deps.maxAttempts ?? 4
  const url = `https://api.telegram.org/bot${opts.token}/sendMessage`
  let lastError = 'unknown error'

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let retryAfterMs: number | null = null
    try {
      const res = await f(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: opts.chatId,
          text: opts.text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          ...(opts.replyToMessageId
            ? { reply_parameters: { message_id: opts.replyToMessageId, allow_sending_without_reply: true } }
            : {}),
        }),
        signal: AbortSignal.timeout(8000),
      })
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        description?: string
        result?: { message_id?: number }
        parameters?: { retry_after?: number }
      }
      if (res.ok && body.ok && typeof body.result?.message_id === 'number') return body.result.message_id

      lastError = `HTTP ${res.status}: ${body.description ?? 'Telegram error'}`
      if (res.status === 429) {
        retryAfterMs = Math.min((body.parameters?.retry_after ?? 1) * 1000, 5000)
      } else if (res.status < 500) {
        throw new Error(lastError) // permanent client error (bad chat id, bad token, bad HTML)
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('HTTP ')) throw err
      lastError = err instanceof Error ? err.message : String(err)
    }

    if (attempt < maxAttempts - 1) {
      const backoff = retryAfterMs ?? 300 * 2 ** attempt + Math.floor(Math.random() * 120)
      await sleep(backoff)
    }
  }
  throw new Error(`Telegram delivery failed after ${maxAttempts} attempts: ${lastError}`)
}
