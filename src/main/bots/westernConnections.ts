import { BOT_BIND_MESSAGE, BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import { ConnectionRejected, runSocket, type BotSender, type ConnectionContext } from './connection'
import { discordUserAgent, sendTelegramText, shorten, telegramUpdate } from './western'

type Payload = Record<string, unknown>
type Transport = Pick<ConnectionContext, 'fetch' | 'signal'>

function record(value: unknown): value is Payload {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Neither transport errors (Telegram tokens appear in URLs) nor provider JSON
// should be forwarded to the UI or used as disconnect reasons.
async function request(
  ctx: Transport,
  url: string,
  options: RequestInit,
  timeout = 10000
): Promise<Payload> {
  try {
    ctx.signal.throwIfAborted()
    const response = await ctx.fetch(url, {
      ...options,
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(timeout)]),
      redirect: 'error'
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (
        response.status === 401 ||
        (url.startsWith('https://api.telegram.org/') && [403, 404, 409].includes(response.status))
      ) {
        throw new ConnectionRejected()
      }
      throw new Error()
    }
    const body: unknown = await response.json()
    if (!record(body)) throw new Error()
    return body
  } catch (error) {
    if (error instanceof ConnectionRejected) throw new ConnectionRejected()
    throw new Error('Bot request failed')
  }
}

// State survives transport retries and stays local to one bot instance.
const polling = new WeakMap<RemoteBot, { since: number; offset?: number }>()

// The temporary poll can close before Telegram acknowledges the batch. Start
// the newly bound bot after the proof, even for commands in that same second.
export function resumeTelegramPolling(bot: RemoteBot, offset: number) {
  if (bot.platform === 'telegram' && Number.isSafeInteger(offset) && offset > 0)
    polling.set(bot, { since: Math.floor(Date.now() / 1000), offset })
}

export async function connectTelegram(bot: RemoteBot, ctx: ConnectionContext): Promise<void> {
  const state = polling.get(bot) ?? { since: Math.floor(Date.now() / 1000) }
  polling.set(bot, state)
  let ready = false
  try {
    while (!ctx.signal.aborted) {
      // A webhook conflict is a configuration error. Never delete the user's webhook.
      const body = await request(
        ctx,
        'https://api.telegram.org/bot' + bot.secret + '/getUpdates',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            offset: state.offset,
            timeout: ready ? 25 : 0,
            allowed_updates: ['message']
          })
        },
        35000
      )
      if (ctx.signal.aborted) return
      if (body.ok !== true || !Array.isArray(body.result)) throw new Error()
      if (!ready) {
        ctx.ready(notificationSender(bot, ctx))
        ready = true
      }
      for (const update of body.result) {
        if (ctx.signal.aborted) return
        if (!record(update) || !Number.isSafeInteger(update.update_id)) throw new Error()
        const id = Number(update.update_id)
        if (id < (state.offset ?? 0)) continue
        let action
        try {
          action = telegramUpdate(bot, ctx, update, state.since)
        } catch {
          // A malformed message must not block all subsequent updates.
        }
        if (action && !('handshake' in action)) await ctx.receive(action)
        state.offset = id + 1
      }
    }
  } catch (error) {
    if (!ctx.signal.aborted)
      throw error instanceof ConnectionRejected
        ? new ConnectionRejected()
        : new Error('Polling failed')
  }
}

type Session = { id: string; gateway: string; sequence: number }
const sessions = new WeakMap<RemoteBot, Session>()
const gateway = 'wss://gateway.discord.gg'
const channelApi = 'https://discord.com/api/v10/channels/'
const directChannels = new WeakMap<RemoteBot, { owner: string; channel: string }>()

function isId(id: unknown): id is string {
  return typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id)
}

function discordHeaders(bot: RemoteBot) {
  return {
    Authorization: 'Bot ' + bot.secret,
    'Content-Type': 'application/json',
    'User-Agent': discordUserAgent
  }
}

function soleRecipient(info: Payload, owner: string) {
  const recipients = info.recipients
  return (
    Array.isArray(recipients) &&
    recipients.length === 1 &&
    record(recipients[0]) &&
    recipients[0].id === owner &&
    !recipients[0].bot
  )
}

async function sendDiscordText(bot: RemoteBot, ctx: Transport, channel: string, text: string) {
  const sent = await request(ctx, channelApi + channel + '/messages', {
    method: 'POST',
    headers: discordHeaders(bot),
    body: JSON.stringify({
      content: shorten(text, 2000),
      allowed_mentions: { parse: [] },
      flags: 4
    })
  })
  if (!isId(sent.id) || (sent.channel_id !== undefined && sent.channel_id !== channel))
    throw new Error('Bot reply failed')
}

// Outgoing notifications only use the configured owner. Gateway or polling
// availability is independent of whether an authenticated REST call can send.
export async function sendWesternNotification(
  bot: RemoteBot,
  ctx: Transport,
  text: string
): Promise<void> {
  try {
    if (bot.platform === 'telegram') {
      await sendTelegramText(bot, ctx, text)
      return
    }
    // Discord interaction callbacks hold a public key, never a bot token.
    const owner = bot.ownerId
    if (
      bot.platform !== 'discord' ||
      bot.mode !== 'long' ||
      !isId(owner) ||
      !/^[\w.-]{16,256}$/.test(bot.secret)
    )
      throw new Error()
    const cached = directChannels.get(bot)
    let channel = cached?.owner === owner ? cached.channel : undefined
    if (!channel) {
      const dm = await request(ctx, 'https://discord.com/api/v10/users/@me/channels', {
        method: 'POST',
        headers: discordHeaders(bot),
        body: JSON.stringify({ recipient_id: owner })
      })
      if (
        dm.type !== 1 ||
        !isId(dm.id) ||
        dm.guild_id ||
        !soleRecipient(dm, owner) ||
        bot.ownerId !== owner ||
        ctx.signal.aborted
      )
        throw new Error()
      channel = dm.id
      directChannels.set(bot, { owner, channel })
    }
    await sendDiscordText(bot, ctx, channel, text)
  } catch {
    directChannels.delete(bot)
    throw new Error('BOT_DELIVERY_FAILED')
  }
}

function notificationSender(bot: RemoteBot, ctx: Transport): BotSender {
  return (text, signal) =>
    sendWesternNotification(
      bot,
      {
        fetch: ctx.fetch,
        signal: signal ? AbortSignal.any([signal, ctx.signal]) : ctx.signal
      },
      text
    )
}

function discordMessages(bot: RemoteBot, ctx: ConnectionContext, signal: AbortSignal) {
  const transport = { fetch: ctx.fetch, signal }
  return async (data: Payload) => {
    const { id, channel_id: channel, content, author, timestamp } = data
    if (
      !isId(id) ||
      !isId(channel) ||
      data.type !== 0 ||
      data.guild_id ||
      data.webhook_id ||
      data.edited_timestamp ||
      data.message_snapshots ||
      data.message_reference ||
      !record(author) ||
      author.bot ||
      author.system ||
      !isId(author.id) ||
      typeof content !== 'string' ||
      !content.trim() ||
      content.includes('\0') ||
      typeof timestamp !== 'string' ||
      !(Math.abs(Date.now() - Date.parse(timestamp)) <= 300000)
    )
      return

    const text = content.trim()
    const pairing = text.startsWith(BOT_BIND_PREFIX)
    const accept = pairing ? ctx.onBind : undefined
    if (pairing) {
      if (bot.mode !== 'long' || !accept || !BOT_BIND_MESSAGE.test(text)) return
    } else if (!bot.enabled || author.id !== bot.ownerId) return

    // A missing guild_id alone does not establish a one-to-one DM.
    const cached = directChannels.get(bot)
    if (channel !== cached?.channel || cached.owner !== author.id) {
      const info = await request(transport, channelApi + channel, { headers: discordHeaders(bot) })
      if (
        info.type !== 1 ||
        info.id !== channel ||
        info.guild_id ||
        signal.aborted ||
        (info.recipients !== undefined && !soleRecipient(info, author.id))
      )
        return
      // A binding candidate must never redirect current-owner notifications.
      if (!pairing) directChannels.set(bot, { owner: bot.ownerId, channel })
    }
    if (accept) {
      // Preserve the attempt active before the channel lookup. Its callback
      // becomes inert on cancellation, replacement or socket reconnection.
      if (!ctx.onBind) return
      accept({
        platform: 'discord',
        ownerId: author.id,
        message: text,
        createdAt: Date.parse(timestamp)
      })
      return
    }
    await ctx.receive({
      id,
      text,
      reply: async (text) => {
        await sendDiscordText(bot, transport, channel, text)
        return {}
      }
    })
  }
}

export async function connectDiscord(bot: RemoteBot, ctx: ConnectionContext): Promise<void> {
  let session = sessions.get(bot)
  const url = (session?.gateway ?? gateway) + '/?v=10&encoding=json'
  await runSocket(ctx, url, ({ socket, signal, end }) => {
    const receiveMessage = discordMessages(bot, ctx, signal)
    let heartbeat: ReturnType<typeof setTimeout>
    let sequence = session?.sequence ?? null
    let acknowledged = true
    let identified = false
    let ready = false
    let pending = Promise.resolve()
    signal.addEventListener('abort', () => clearTimeout(heartbeat), { once: true })
    socket.addEventListener(
      'close',
      ({ code }) => {
        if (signal.aborted) return
        if ([4007, 4009].includes(code)) sessions.delete(bot)
        if ([4004, 4010, 4011, 4012, 4013, 4014].includes(code)) {
          sessions.delete(bot)
          end(new ConnectionRejected())
        }
      },
      { once: true }
    )

    function beat() {
      acknowledged = false
      socket.send(JSON.stringify({ op: 1, d: sequence }))
    }
    function schedule(interval: number, delay: number) {
      heartbeat = setTimeout(() => {
        if (signal.aborted) return
        if (!acknowledged) return end()
        try {
          beat()
          schedule(interval, interval)
        } catch {
          end()
        }
      }, delay)
    }
    socket.onmessage = (event) => {
      if (signal.aborted) return
      try {
        const { op, d, t, s } = JSON.parse(event.data)
        if (op === 7 || op === 9) {
          if (op === 9 && d !== true) sessions.delete(bot)
          return end()
        }
        if (op === 11) {
          acknowledged = true
          return
        }
        if (op === 1) return beat()
        if (op === 10) {
          const interval = d.heartbeat_interval
          if (
            identified ||
            !Number.isSafeInteger(interval) ||
            interval <= 0 ||
            interval > 2147483647
          )
            return end()
          identified = true
          schedule(interval, Math.random() * interval)
          const token = bot.secret
          socket.send(
            JSON.stringify(
              session
                ? { op: 6, d: { token, session_id: session.id, seq: session.sequence } }
                : {
                    op: 2,
                    d: {
                      token,
                      intents: 1 << 12,
                      properties: {
                        os: process.platform,
                        browser: 'AI Art Engine',
                        device: 'AI Art Engine'
                      }
                    }
                  }
            )
          )
          return
        }
        if (op !== 0 || !identified || !Number.isSafeInteger(s)) return
        sequence = s
        if (t === 'READY') {
          if (typeof d.session_id !== 'string' || !d.session_id) return end()
          const target = d.resume_gateway_url
          // Never transmit the bot credential to an arbitrary resume URL.
          const safe =
            typeof target === 'string' &&
            /^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/.test(target)
          session = {
            id: d.session_id,
            gateway: safe ? target.replace(/\/$/, '') : gateway,
            sequence: s
          }
          sessions.set(bot, session)
        }
        if (!session) return
        // A resumed stream replays missed dispatches before RESUMED.
        if (!ready) {
          ctx.ready(notificationSender(bot, { fetch: ctx.fetch, signal }))
          ready = true
        }
        const active = session
        pending = pending
          .then(async () => {
            if (signal.aborted) return
            if (t === 'MESSAGE_CREATE' && record(d)) await receiveMessage(d)
            if (!signal.aborted) active.sequence = s
          })
          .catch((error) =>
            end(error instanceof ConnectionRejected ? new ConnectionRejected() : undefined)
          )
      } catch {
        end()
      }
    }
  }).catch((error) => {
    if (!ctx.signal.aborted)
      throw error instanceof ConnectionRejected
        ? new ConnectionRejected()
        : new Error('Gateway failed')
  })
}
