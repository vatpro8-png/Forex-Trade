import { serverEnv } from './env'
import { adminClient } from './supabase-server'
import { formatMilestoneMessage, formatSignalMessage, sendTelegram } from './telegram'
import type { SignalRow } from './types'

async function autoBroadcastEnabled(): Promise<boolean> {
  const { data } = await adminClient()
    .from('site_settings')
    .select('auto_broadcast_telegram')
    .eq('id', 1)
    .maybeSingle<{ auto_broadcast_telegram: boolean }>()
  return data ? data.auto_broadcast_telegram : true
}

/** Publishes a freshly stored signal to Telegram and records the message id (used for threaded updates). */
export async function broadcastNewSignal(signal: SignalRow): Promise<void> {
  const env = serverEnv()
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return
  try {
    if (!(await autoBroadcastEnabled())) return
    const messageId = await sendTelegram({
      token: env.TELEGRAM_BOT_TOKEN,
      chatId: env.TELEGRAM_CHAT_ID,
      text: formatSignalMessage(signal, env.SITE_URL),
    })
    await adminClient().from('signals').update({ telegram_message_id: messageId }).eq('id', signal.id)
  } catch (err) {
    console.error('[telegram] new-signal broadcast failed:', err instanceof Error ? err.message : err)
  }
}

/** Replies to the original Telegram message when TP/SL is hit. */
export async function broadcastMilestone(signal: SignalRow, status: string, pips: number): Promise<void> {
  const env = serverEnv()
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return
  try {
    if (!(await autoBroadcastEnabled())) return
    await sendTelegram({
      token: env.TELEGRAM_BOT_TOKEN,
      chatId: env.TELEGRAM_CHAT_ID,
      text: formatMilestoneMessage(signal, status, pips),
      replyToMessageId: signal.telegram_message_id,
    })
  } catch (err) {
    console.error('[telegram] milestone broadcast failed:', err instanceof Error ? err.message : err)
  }
}
