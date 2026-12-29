import {
  botEvents,
  maxBotChannels,
  needsBotDestination,
  supportsBotBinding,
  type BotChannelInput,
  type BotChannelView,
  type RemoteBotInput,
  type RemoteBotSettingsInput,
  type RemoteBotView,
  type RemoteBot
} from '@shared/bots'
import { splitPlatformEndpoint, validateChannels } from '../../../packages/bots/index.mjs'
import { validateRemote, type RemoteConfig } from './remote'
import { validBotCredentials } from './identity'

function valid(value: unknown): asserts value {
  if (!value) throw new Error('BOT_INVALID')
}

function credential(value: string | undefined, saved: string | undefined, changed: boolean) {
  if (value !== undefined) {
    valid(typeof value === 'string')
    return value.trim()
  }
  // Never test or save an existing token against a newly entered URL/account.
  if (changed && saved) throw new Error('BOT_SECRET_REQUIRED')
  return saved ?? ''
}

/** Old versions stored an opaque URL in the keyring. Only expose the base of
 * recognized formats. Unknown legacy URLs stay opaque until explicitly replaced. */
export function migrateChannel(channel: BotChannelInput): BotChannelInput {
  if (channel.key !== undefined || !channel.endpoint) return channel
  const parts = splitPlatformEndpoint(channel)
  return parts.key ? { ...channel, ...parts } : channel
}

export function channelsForSave(inputs: BotChannelInput[], stored: BotChannelInput[]) {
  valid(Array.isArray(inputs) && inputs.length <= maxBotChannels)
  const channels = inputs.map((input) => {
    valid(input && typeof input === 'object')
    const prev = stored.find((c) => c.id === input.id && c.platform === input.platform)
    const entered = credential(input.endpoint, prev?.endpoint, false)
    const { endpoint, key: embedded } = splitPlatformEndpoint({ ...input, endpoint: entered })
    const changed =
      endpoint !== (prev?.endpoint ?? '') || (input.appId ?? '') !== (prev?.appId ?? '')
    const secret = credential(input.secret, prev?.secret, changed)
    const key = credential(embedded || input.key, prev?.key, changed)
    const legacy = prev?.endpoint && prev.key === undefined && input.endpoint === undefined
    valid(!legacy || !key)
    return { ...input, endpoint, secret, key: legacy ? undefined : key }
  })
  validateChannels(channels)
  return channels
}

export function channelView(channel: BotChannelInput): BotChannelView {
  const { endpoint, key, secret, ...rest } = channel
  const show =
    endpoint &&
    key !== undefined &&
    ![...new URL(endpoint).searchParams.keys()].some((name) =>
      /^(?:key|.*token|.*secret|signature|api_key)$/i.test(name)
    )
  return {
    ...rest,
    ...(show ? { endpoint } : {}),
    hasEndpoint: !!endpoint,
    hasKey: !!key,
    hasSecret: !!secret
  }
}

/** A draft authenticates only the application. The sender must come from its event stream. */
export function bindingDraft(input: RemoteBotInput, stored: RemoteConfig): RemoteBot {
  valid(input && supportsBotBinding(input) && !input.outbound && !input.token && !input.aesKey)
  const {
    platform,
    enabled,
    notify = false,
    includePreview = false,
    events = [...botEvents]
  } = input
  valid(input.appId === undefined || typeof input.appId === 'string')
  const appId = input.appId || undefined
  valid(
    typeof enabled === 'boolean' &&
      typeof notify === 'boolean' &&
      typeof includePreview === 'boolean'
  )
  valid(
    Array.isArray(events) &&
      events.length &&
      events.every((e) => botEvents.includes(e)) &&
      new Set(events).size === events.length
  )
  const previous = stored.bots.find((b) => b.platform === platform && b.mode === 'long')
  const secret = credential(
    input.secret,
    previous?.secret,
    appId !== (previous?.appId || undefined)
  )
  const draft: RemoteBot = {
    platform,
    mode: 'long',
    appId,
    secret,
    ownerId: '',
    enabled,
    notify,
    includePreview,
    events
  }
  valid(validBotCredentials(draft))
  return draft
}

export function remoteForSave(input: RemoteBotSettingsInput, stored: RemoteConfig): RemoteConfig {
  valid(input && Array.isArray(input.bots) && input.bots.length <= 6)
  const bots = input.bots.map((row) => {
    valid(row && typeof row === 'object')
    const { platform, mode, enabled, ownerId, appId } = row
    // A field such as Discord's secret means a different credential in each mode.
    const prev = stored.bots.find(
      (c) => c.platform === platform && (c.mode ?? 'callback') === (mode ?? 'callback')
    )
    const changed = ownerId !== prev?.ownerId || (appId ?? '') !== (prev?.appId ?? '')
    const tokenChanged =
      changed ||
      (platform === 'telegram' && row.secret !== undefined && row.secret !== prev?.secret)
    // Inbound callback fields are hidden for notification-only accounts. Never
    // reuse a previous identity's callback credentials when control is re-enabled.
    const discardInbound = mode !== 'long' && !enabled
    const notify = row.notify === undefined ? (prev?.notify ?? false) : row.notify
    const events =
      row.events === undefined || (!notify && Array.isArray(row.events) && !row.events.length)
        ? (prev?.events ?? [...botEvents])
        : row.events
    const includePreview =
      row.includePreview === undefined ? (prev?.includePreview ?? false) : row.includePreview
    let outbound: BotChannelInput | undefined
    if (row.outbound || prev?.outbound) {
      valid(needsBotDestination(row))
      // Only a callback without a native sender has a separate destination.
      // Its notification switch and filter are always controlled by the parent.
      const channel = row.outbound ?? prev!.outbound!
      valid(channel.platform === platform)
      outbound = channelsForSave(
        [{ ...channel, enabled: notify, events, includePreview }],
        prev?.outbound ? [prev.outbound] : []
      )[0]
    }
    return {
      platform,
      mode,
      enabled,
      notify,
      events,
      includePreview,
      outbound,
      ownerId,
      appId,
      secret: credential(row.secret, prev?.secret, changed),
      token: discardInbound && tokenChanged ? '' : credential(row.token, prev?.token, tokenChanged),
      aesKey: discardInbound && changed ? '' : credential(row.aesKey, prev?.aesKey, changed)
    }
  })
  const next = { port: input.port, bots }
  validateRemote(next)
  return next
}

export function remoteView(row: RemoteBot): RemoteBotView {
  const { platform, mode, enabled, ownerId, appId, secret, token, aesKey, outbound } = row
  return {
    platform,
    mode,
    enabled,
    notify: row.notify ?? false,
    events: row.events ?? [...botEvents],
    includePreview: row.includePreview ?? false,
    ...(outbound && { outbound: channelView(outbound) }),
    ownerId,
    appId,
    hasSecret: !!secret,
    hasToken: !!token,
    hasAesKey: !!aesKey
  }
}
