import { createPublicKey, timingSafeEqual, verify } from 'node:crypto'
import { BOT_BIND_MESSAGE, BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import type { BotCallback, BotReply, BotRequest } from './callback'
import type { ConnectionContext } from './connection'

function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid bot credentials or request')
}

function numericId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)
}

export function validateWestern(config: RemoteBot): void {
  const { platform, ownerId, appId, secret, token } = config
  check(typeof secret === 'string')
  if (platform === 'webhook') {
    check(/^[!-~]{32,256}$/.test(secret))
    return
  }
  check(numericId(ownerId))
  if (platform === 'telegram') {
    check(Number.isSafeInteger(Number(ownerId)) && /^\d{1,20}:[\w-]{1,256}$/.test(secret))
    check(typeof token === 'string' && /^[\w-]{32,256}$/.test(token))
    return
  }
  check(platform === 'discord' && numericId(appId) && /^[\da-f]{64}$/i.test(secret))
}

function matches(value: unknown, expected: string) {
  if (typeof value !== 'string') return false
  const actual = Buffer.from(value)
  const wanted = Buffer.from(expected)
  return actual.length === wanted.length && timingSafeEqual(actual, wanted)
}

function fresh(seconds: unknown) {
  return (
    typeof seconds === 'number' &&
    Number.isSafeInteger(seconds) &&
    Math.abs(Date.now() / 1000 - seconds) <= 300
  )
}

function object(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}

function parse(raw: Buffer) {
  try {
    return object(JSON.parse(raw.toString('utf8')))
  } catch {
    // JSON parser messages may contain fragments of a private command.
    throw new Error('Invalid bot request')
  }
}

function command(text: unknown): string {
  check(typeof text === 'string' && text.trim() && !text.includes('\0'))
  return text.trim()
}

export function shorten(text: string, limit: number) {
  if (text.length <= limit) return text
  return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

type ReplyTransport = { fetch: typeof fetch; signal?: AbortSignal }

export const discordUserAgent = 'DiscordBot (https://github.com/Justin-sky/ai-art-engine, 1.0)'

async function deliver(
  req: ReplyTransport,
  url: string,
  method: 'POST' | 'PATCH',
  body: object
): Promise<BotReply> {
  try {
    req.signal?.throwIfAborted()
    const response = await req.fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(method === 'PATCH' && { 'User-Agent': discordUserAgent })
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: req.signal
        ? AbortSignal.any([req.signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000)
    })
    if (method === 'POST' && response.ok) check(object(await response.json()).ok === true)
    else await response.body?.cancel()
    check(response.ok)
    return {}
  } catch {
    throw new Error('Bot reply failed')
  }
}

export function sendTelegramText(config: RemoteBot, req: ReplyTransport, text: string) {
  check(numericId(config.ownerId) && Number.isSafeInteger(Number(config.ownerId)))
  check(config.platform === 'telegram' && /^\d{1,20}:[\w-]{1,256}$/.test(config.secret))
  return deliver(req, 'https://api.telegram.org/bot' + config.secret + '/sendMessage', 'POST', {
    chat_id: config.ownerId,
    text: shorten(text, 4096),
    protect_content: true,
    link_preview_options: { is_disabled: true }
  })
}

function telegram(config: RemoteBot, req: BotRequest): BotCallback {
  check(matches(req.headers['x-telegram-bot-api-secret-token'], config.token!))
  return telegramUpdate(config, req, parse(req.raw))
}

/** Both authenticated HTTPS callbacks and getUpdates deliver the same Update object. */
export function telegramUpdate(
  config: RemoteBot,
  req: ReplyTransport & Pick<ConnectionContext, 'onBind'>,
  update: Record<string, unknown>,
  since = 0
): BotCallback {
  const { update_id: id } = update
  check(typeof id === 'number' && Number.isSafeInteger(id) && id >= 0)
  const ignored = { handshake: { body: { ok: true } } }
  if (!update.message) return ignored
  const message = object(update.message)
  if (
    !message.from ||
    typeof message.text !== 'string' ||
    !message.text ||
    message.forward_origin ||
    message.via_bot ||
    message.sender_business_bot ||
    message.business_connection_id ||
    message.guest_query_id ||
    message.sender_chat
  )
    return ignored
  const from = object(message.from)
  const chat = object(message.chat)
  if (
    chat.type !== 'private' ||
    from.is_bot !== false ||
    typeof from.id !== 'number' ||
    !Number.isSafeInteger(from.id) ||
    from.id <= 0 ||
    chat.id !== from.id ||
    !fresh(message.date) ||
    Number(message.date) < since
  )
    return ignored
  const text = message.text.trim()
  // Never interpret pairing messages (including redelivery) as owner commands.
  if (text.startsWith(BOT_BIND_PREFIX)) {
    if (
      config.mode === 'long' &&
      !message.reply_to_message &&
      !message.external_reply &&
      !message.quote &&
      !message.edit_date &&
      !message.forward_date &&
      !message.forward_from &&
      !message.is_automatic_forward &&
      BOT_BIND_MESSAGE.test(text)
    )
      req.onBind?.({
        platform: 'telegram',
        ownerId: String(from.id),
        message: text,
        createdAt: Number(message.date) * 1000,
        telegramOffset: id + 1
      })
    return ignored
  }
  if (!config.enabled || String(from.id) !== config.ownerId) return ignored
  return {
    id: String(id),
    text: command(text),
    ack: { body: { ok: true } },
    reply: (text) => sendTelegramText(config, req, text)
  }
}

function discord(config: RemoteBot, req: BotRequest): BotCallback {
  const signature = req.headers['x-signature-ed25519']
  const timestamp = req.headers['x-signature-timestamp']
  check(typeof signature === 'string' && /^[\da-f]{128}$/i.test(signature))
  check(typeof timestamp === 'string' && /^\d{10}$/.test(timestamp) && fresh(Number(timestamp)))
  const key = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(config.secret, 'hex').toString('base64url') },
    format: 'jwk'
  })
  // Discord signs the timestamp and unmodified request bytes, including PING.
  check(
    verify(
      null,
      Buffer.concat([Buffer.from(timestamp), req.raw]),
      key,
      Buffer.from(signature, 'hex')
    )
  )
  const data = parse(req.raw)
  if (data.type === 1) return { handshake: { body: { type: 1 } } }
  check(data.application_id === config.appId && data.type === 2 && numericId(data.id))
  check(data.context === 1 && !data.guild_id && !data.guild && !data.member)
  const user = object(data.user)
  check(user.id === config.ownerId && !user.bot)
  const slash = object(data.data)
  check(
    slash.name === 'studio' &&
      slash.type === 1 &&
      Array.isArray(slash.options) &&
      slash.options.length === 1
  )
  const option = object(slash.options[0])
  check(option.name === 'text' && option.type === 3)
  const text = command(option.value)
  check(!text.startsWith(BOT_BIND_PREFIX))
  check(typeof data.token === 'string' && /^[\w-][\w.=-]{0,1023}$/.test(data.token))
  const url =
    'https://discord.com/api/v10/webhooks/' +
    config.appId +
    '/' +
    data.token +
    '/messages/@original'
  return {
    id: data.id,
    text,
    // Defer within Discord's three-second window; edit only this private response.
    ack: { body: { type: 5, data: { flags: 64 } } },
    reply: (text) =>
      deliver(req, url, 'PATCH', { content: shorten(text, 2000), allowed_mentions: { parse: [] } })
  }
}

export async function westernCallback(config: RemoteBot, req: BotRequest): Promise<BotCallback> {
  check(config.enabled && req.method === 'POST')
  validateWestern(config)
  if (config.platform === 'telegram') return telegram(config, req)
  if (config.platform === 'discord') return discord(config, req)
  check(matches(req.headers.authorization, 'Bearer ' + config.secret))
  const data = parse(req.raw)
  check(
    Object.keys(data).length === 2 &&
      typeof data.id === 'string' &&
      /^[\w.:-]{1,128}$/.test(data.id)
  )
  return {
    id: data.id,
    text: command(data.text),
    reply: async (text) => ({ body: { text } })
  }
}
