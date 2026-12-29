export const botPlatforms = ['feishu', 'wecom', 'qq', 'telegram', 'discord', 'webhook'] as const
export const botEvents = ['approval', 'paused', 'completed', 'failed', 'cancelled'] as const
export const maxBotChannels = 16
export type BotPlatform = (typeof botPlatforms)[number]
export type BotEvent = (typeof botEvents)[number]

export interface BotMessage {
  id: string
  platform: BotPlatform
  direction: 'in' | 'out'
  kind: 'command' | 'reply' | 'notification' | 'test'
  status: 'received' | 'sending' | 'sent' | 'failed'
  text: string
  createdAt: number
  channel?: string
}

export interface BotChannelInput {
  id: string
  name: string
  platform: BotPlatform
  enabled: boolean
  events: BotEvent[]
  includePreview: boolean
  endpoint?: string
  /** Credential embedded in the outgoing URL. Independent of signing and Bearer secrets. */
  key?: string
  secret?: string
  target?: string
  appId?: string
}
export type BotChannelView = Omit<BotChannelInput, 'key' | 'secret'> & {
  hasEndpoint: boolean
  hasKey: boolean
  hasSecret: boolean
}

export type RemoteBotMode = 'callback' | 'long'
export type BotConnectionStatus = 'connecting' | 'connected' | 'retrying' | 'error'

export const BOT_BIND_PREFIX = '绑定' // cjk-ok Private chat pairing protocol
export const BOT_BIND_MESSAGE = new RegExp('^' + BOT_BIND_PREFIX + '\\s+([0-9a-f]{12})$', 'i')

export function supportsBotBinding(bot: Pick<RemoteBot, 'platform' | 'mode'>) {
  return bot.mode === 'long' && bot.platform !== 'webhook' && botPlatforms.includes(bot.platform)
}

export interface BotBindingView {
  id: string
  status: 'connecting' | 'waiting' | 'saving' | 'bound' | 'expired' | 'error' | 'cancelled'
  expiresAt: number
  /** Only present while the authenticated connection is waiting for a direct message. */
  message?: string
  ownerId?: string
}

/** Only the main process holds the resolved credentials. */
export interface RemoteBot {
  platform: BotPlatform
  /** Absent in older settings, which always used HTTP callbacks. */
  mode?: RemoteBotMode
  /** Only this switch grants permission to dispatch incoming commands. */
  enabled: boolean
  notify?: boolean
  events?: BotEvent[]
  includePreview?: boolean
  /** For inbound callback credentials that cannot send proactive messages. */
  outbound?: BotChannelInput
  ownerId: string
  appId?: string
  secret: string
  token?: string
  aesKey?: string
}
export type RemoteBotInput = Omit<RemoteBot, 'secret'> & { secret?: string }
export type RemoteBotView = Omit<RemoteBot, 'secret' | 'token' | 'aesKey' | 'outbound'> & {
  outbound?: BotChannelView
  status?: BotConnectionStatus
  hasSecret: boolean
  hasToken: boolean
  hasAesKey: boolean
}
export function needsBotDestination(bot: Pick<RemoteBot, 'platform' | 'mode'>) {
  return bot.mode !== 'long' && ['wecom', 'discord', 'webhook'].includes(bot.platform)
}
export interface RemoteBotSettingsInput {
  port: number
  bots: RemoteBotInput[]
}
export interface RemoteBotSettingsView {
  port: number
  bots: RemoteBotView[]
  listening: boolean
}

export interface BotCommand {
  binding: string
  text: string
  expiresAt: number
}
