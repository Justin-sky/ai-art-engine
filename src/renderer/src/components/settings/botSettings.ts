import {
  botEvents,
  needsBotDestination,
  type BotChannelInput,
  type BotChannelView,
  type BotEvent,
  type BotPlatform,
  type RemoteBotInput,
  type RemoteBotMode,
  type RemoteBotView
} from '@shared/bots'

const channelEndpoints: Partial<Record<BotPlatform, string>> = {
  feishu: 'https://open.feishu.cn/open-apis/bot/v2/hook',
  wecom: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send'
}

export function newBotChannel(
  platform: BotChannelInput['platform'],
  name: string
): BotChannelInput {
  const endpoint = channelEndpoints[platform]
  return {
    id: crypto.randomUUID(),
    name,
    platform,
    ...(endpoint ? { endpoint } : {}),
    enabled: false,
    events: [...botEvents],
    includePreview: false
  }
}

/** Explicit IPC payload. Redacted fields stay omitted unless replaced or explicitly cleared. */
export function botInput(channel: BotChannelInput | BotChannelView): BotChannelInput {
  const { id, platform, name, enabled, events, includePreview, target, appId } = channel
  return {
    id,
    platform,
    name: name.trim(),
    enabled,
    events: [...events],
    includePreview: includePreview && events.includes('completed'),
    ...(target ? { target: target.trim() } : {}),
    ...(appId ? { appId: appId.trim() } : {}),
    ...(channel.endpoint?.trim() ? { endpoint: channel.endpoint.trim() } : {}),
    ...('key' in channel && channel.key !== undefined ? { key: channel.key.trim() } : {}),
    ...('secret' in channel && channel.secret !== undefined
      ? { secret: channel.secret.trim() }
      : {})
  }
}

/** A copied full webhook must never put its key into the visible URL input. */
export function splitBotPaste(platform: BotPlatform, value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return
  }
  if (url.username || url.password || url.hash) return
  if (platform === 'feishu' || platform === 'discord') {
    const match =
      platform === 'feishu'
        ? /^(\/open-apis\/bot\/v2\/hook)\/([\w-]+)\/?$/.exec(url.pathname)
        : /^(\/api\/(?:v\d+\/)?webhooks\/\d+)\/([\w.-]+)\/?$/.exec(url.pathname)
    if (!match) return
    return { endpoint: url.origin + match[1] + url.search, key: match[2]! }
  }
  if (!['wecom', 'webhook', 'qq'].includes(platform)) return
  const keys = url.searchParams.getAll('key')
  if (keys.length !== 1 || !keys[0]) return
  url.searchParams.delete('key')
  return { endpoint: url.toString(), key: keys[0] }
}

type RemoteField = 'appId' | 'secret' | 'token' | 'aesKey' | 'ownerId'
type RemoteFields = Partial<Record<RemoteField, string>>
export type BotDraft = RemoteBotInput & {
  notify: boolean
  events: BotEvent[]
  includePreview: boolean
}
const callbackFields: Record<BotPlatform, RemoteFields> = {
  feishu: {
    appId: 'App ID',
    secret: 'App Secret',
    token: 'Verification Token',
    aesKey: 'Encrypt Key',
    ownerId: 'open_id'
  },
  wecom: { appId: 'CorpID', token: 'Token', aesKey: 'EncodingAESKey', ownerId: 'UserID' },
  qq: { appId: 'AppID', secret: 'Client Secret', ownerId: 'OpenID' },
  telegram: { secret: 'Bot Token', token: 'Webhook secret_token', ownerId: 'User ID' },
  discord: { appId: 'Application ID', secret: 'Ed25519 Public Key (hex)', ownerId: 'User ID' },
  webhook: { secret: 'Bearer Token' }
}

const longFields: Record<Exclude<BotPlatform, 'webhook'>, RemoteFields> = {
  feishu: { appId: 'App ID', secret: 'App Secret', ownerId: 'open_id' },
  wecom: { appId: 'Bot ID', secret: 'Secret', ownerId: 'UserID' },
  qq: callbackFields.qq,
  telegram: { secret: 'Bot Token', ownerId: 'User ID' },
  discord: { secret: 'Bot Token', ownerId: 'User ID' }
}

function credentialFields({ platform, mode }: RemoteBotInput | RemoteBotView): RemoteFields {
  return mode === 'long' && platform !== 'webhook' ? longFields[platform] : callbackFields[platform]
}

export function remoteFields(bot: RemoteBotInput): RemoteFields {
  if (bot.enabled || bot.mode === 'long') return credentialFields(bot)
  // Callback-only credentials are unnecessary when the bot just sends notifications.
  if (bot.platform === 'webhook' || needsBotDestination(bot)) return {}
  return longFields[bot.platform]
}

function notifications(bot?: RemoteBotInput | RemoteBotView) {
  const events = [...(bot?.events ?? botEvents)]
  return {
    notify: bot?.notify === true,
    events,
    includePreview: bot?.includePreview === true && events.includes('completed')
  }
}

export function newRemoteBot(platform: BotPlatform): BotDraft {
  return {
    platform,
    mode: platform === 'webhook' ? 'callback' : 'long',
    ownerId: '',
    enabled: false,
    ...notifications()
  }
}

/** The same field can mean a different credential or app identity after a mode change. */
export function changeRemoteMode(bot: RemoteBotInput, mode: RemoteBotMode): BotDraft {
  const { platform, ownerId, enabled, appId } = bot
  return {
    platform,
    mode: platform === 'webhook' ? 'callback' : mode,
    ownerId,
    enabled,
    ...notifications(bot),
    ...(appId && (platform === 'feishu' || platform === 'qq') ? { appId } : {})
  }
}

export function remoteInput(bot: RemoteBotInput | RemoteBotView): BotDraft {
  const { platform, ownerId, enabled } = bot
  const mode = platform === 'webhook' ? 'callback' : (bot.mode ?? 'callback')
  const settings = notifications(bot)
  const input: BotDraft = { platform, mode, enabled, ownerId: ownerId.trim(), ...settings }
  if (bot.outbound && needsBotDestination(input)) {
    input.outbound = {
      ...botInput(bot.outbound),
      enabled: settings.notify,
      events: [...settings.events],
      includePreview: settings.includePreview
    }
  }
  const fields = credentialFields(input)
  for (const key of ['appId', 'secret', 'token', 'aesKey'] as const) {
    const value = (bot as RemoteBotInput)[key]?.trim()
    if (value && fields[key]) input[key] = value
  }
  return input
}

/** Do not save half-entered credentials for a feature that was just turned off. */
export function botForSave(draft: BotDraft, saved?: RemoteBotView): BotDraft {
  const input = remoteInput(draft)
  if (!input.notify && !input.events.length) {
    input.events = [...(saved?.events?.length ? saved.events : botEvents)]
  }
  if (input.mode === 'callback' && !input.enabled) {
    delete input.token
    delete input.aesKey
    if (needsBotDestination(input)) {
      delete input.secret
      input.ownerId = saved?.ownerId ?? ''
      if (saved?.appId) input.appId = saved.appId
      else delete input.appId
    }
  }
  if (!input.notify) {
    if (saved?.outbound && needsBotDestination(input)) {
      input.outbound = {
        ...botInput(saved.outbound),
        enabled: false,
        events: [...input.events],
        includePreview: input.includePreview
      }
    } else delete input.outbound
  }
  return input
}

export function canTestBot(bot: RemoteBotView) {
  return (
    !!bot.notify && (bot.platform !== 'wecom' || bot.mode !== 'long' || bot.status === 'connected')
  )
}

export function hasConnection(bot: RemoteBotInput | RemoteBotView) {
  return bot.mode === 'long' && (bot.enabled || (bot.platform === 'wecom' && bot.notify === true))
}

export function remoteStatus(bot: RemoteBotView) {
  if (!bot.enabled && !bot.notify) return 'off'
  return hasConnection(bot) ? (bot.status ?? 'connecting') : 'on'
}

export function hasRemoteField(bot: RemoteBotView | undefined, key: RemoteField): boolean {
  if (!bot) return false
  if (key === 'secret') return bot.hasSecret
  if (key === 'token') return bot.hasToken
  if (key === 'aesKey') return bot.hasAesKey
  return false
}

export function botErrorKey(error: unknown): string {
  // Electron wraps invoke failures. Do not show request URLs or provider response bodies.
  const code = String(error).match(
    /\bBOT_(?:INVALID|SECRET_REQUIRED|STORAGE_UNAVAILABLE|DELIVERY_FAILED|STORAGE_ERROR|LISTEN_FAILED)\b/
  )
  return 'settings.bots.errors.' + (code?.[0] ?? 'other')
}
