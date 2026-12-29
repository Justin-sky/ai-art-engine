import type { BotMessage, BotPlatform } from '@shared/bots'

export type BotMessageFilter = 'all' | 'in' | 'out' | 'failed'

export function filterBotMessages(
  messages: BotMessage[],
  platform: BotPlatform | 'all',
  filter: BotMessageFilter,
  search: string
): BotMessage[] {
  const term = search.trim().toLowerCase()
  return messages.filter((message) => {
    if (platform !== 'all' && message.platform !== platform) return false
    if (filter === 'failed' && message.status !== 'failed') return false
    if ((filter === 'in' || filter === 'out') && message.direction !== filter) return false
    return !term || [message.channel, message.text].some((s) => s?.toLowerCase().includes(term))
  })
}
