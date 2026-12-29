import { createHash, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  botEvents,
  botPlatforms,
  needsBotDestination,
  type RemoteBot,
  type BotPlatform
} from '@shared/bots'
import { validateChannels } from '../../../packages/bots/index.mjs'
import type { BotCallback, BotReply, BotRequest } from './callback'
import { chinaCallback, sendChinaNotification, validateChina } from './china'
import { westernCallback, validateWestern } from './western'
import { BotConnection, type Connector, type BotBindEvent } from './connection'
import { validBotCredentials, validBotOwner } from './identity'
import { connectFeishu, connectWecom } from './chinaConnections'
import { connectDiscord, connectTelegram, sendWesternNotification } from './westernConnections'
import { connectQQ } from './qqConnection'

export interface RemoteConfig {
  port: number
  bots: RemoteBot[]
}

function domestic(config: RemoteBot): boolean {
  return ['feishu', 'wecom', 'qq'].includes(config.platform)
}

const providers: Partial<Record<BotPlatform, Connector>> = {
  feishu: connectFeishu,
  wecom: connectWecom,
  qq: connectQQ,
  telegram: connectTelegram,
  discord: connectDiscord
}

function validConnection(bot: RemoteBot) {
  return validBotCredentials(bot) && validBotOwner(bot.platform, bot.ownerId)
}

// Changes to the notification filter must not restart sockets or reset /use.
function sameBinding(a: RemoteBot, b: RemoteBot) {
  return (
    a.platform === b.platform &&
    (a.mode ?? 'callback') === (b.mode ?? 'callback') &&
    a.enabled === b.enabled &&
    a.ownerId === b.ownerId &&
    a.appId === b.appId &&
    a.secret === b.secret &&
    (a.token ?? '') === (b.token ?? '') &&
    (a.aesKey ?? '') === (b.aesKey ?? '')
  )
}

export function validateRemote(config: RemoteConfig): void {
  try {
    if (
      !Number.isInteger(config.port) ||
      config.port < 1024 ||
      config.port > 65535 ||
      !Array.isArray(config.bots) ||
      config.bots.length > botPlatforms.length
    )
      throw new Error()
    const seen = new Set()
    for (const bot of config.bots) {
      if (
        !botPlatforms.includes(bot.platform) ||
        (bot.mode !== undefined && bot.mode !== 'long' && bot.mode !== 'callback') ||
        seen.has(bot.platform) ||
        typeof bot.enabled !== 'boolean' ||
        (bot.notify !== undefined && typeof bot.notify !== 'boolean') ||
        (bot.includePreview !== undefined && typeof bot.includePreview !== 'boolean') ||
        (bot.events !== undefined &&
          (!Array.isArray(bot.events) ||
            !bot.events.length ||
            !bot.events.every((event) => botEvents.includes(event)) ||
            new Set(bot.events).size !== bot.events.length)) ||
        typeof bot.ownerId !== 'string' ||
        typeof bot.secret !== 'string'
      )
        throw new Error()
      for (const value of [bot.secret, bot.ownerId, bot.appId, bot.token, bot.aesKey]) {
        if (
          value !== undefined &&
          (typeof value !== 'string' || value.length > 1024 || /[\s\p{Cc}]/u.test(value))
        )
          throw new Error()
      }
      seen.add(bot.platform)
      if (bot.outbound !== undefined) {
        if (!needsBotDestination(bot) || bot.outbound.platform !== bot.platform) throw new Error()
        validateChannels([bot.outbound])
      }
      if (needsBotDestination(bot) && bot.notify && !bot.outbound) throw new Error()
      if (bot.mode === 'long') {
        if (!validConnection(bot)) throw new Error()
      } else if (!bot.enabled && needsBotDestination(bot) && bot.outbound) {
        // Notification-only callbacks do not require inbound secrets or a port.
        continue
      } else if (!bot.enabled && !needsBotDestination(bot)) {
        if (!validConnection({ ...bot, token: undefined, aesKey: undefined })) throw new Error()
      } else if (domestic(bot)) validateChina(bot)
      else validateWestern(bot)
    }
  } catch {
    throw new Error('BOT_INVALID')
  }
}

function respond(res: ServerResponse | undefined, { status = 200, body, type }: BotReply) {
  if (!res || res.writableEnded) return
  res.statusCode = status
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Type',
    (type ?? (typeof body === 'string' ? 'text/plain' : 'application/json')) + '; charset=utf-8'
  )
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 128 * 1024) throw new Error()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export type ReplayLog = [string, number][]

// A callback may be retried even after a successful task launch. Commit only
// authenticated message IDs, before acknowledging or touching a chat session.
export class RemoteListener {
  private active?: Server
  private port?: number
  private bots: RemoteBot[] = []
  private generation = randomUUID()
  private busy = new Set<RemoteBot>()
  private ids = new Map<string, number>()
  private connections = new Map<BotPlatform, BotConnection>()
  constructor(
    private readonly dispatch: (binding: string, text: string) => Promise<string>,
    private readonly persist: (ids: ReplayLog) => void,
    private readonly request = globalThis.fetch,
    private readonly record?: (
      platform: BotPlatform,
      text: string,
      incoming: boolean
    ) => (success: boolean) => void,
    private readonly socket: (url: string) => WebSocket = (url) => new WebSocket(url)
  ) {}

  restore(log: ReplayLog) {
    this.ids = new Map(log)
  }

  get listening(): boolean {
    return !!this.active?.listening
  }

  status(platform: BotPlatform) {
    return this.connections.get(platform)?.status
  }

  observeBinding(bot: RemoteBot, accept: (event: BotBindEvent) => void) {
    // A second socket or poller can consume the event or disconnect the original owner.
    const provider = providers[bot.platform]
    if (bot.mode !== 'long' || !provider) throw new Error('BOT_INVALID')
    const current = this.connections.get(bot.platform)
    const shared =
      current &&
      (current.bot.appId ?? '') === (bot.appId ?? '') &&
      current.bot.secret === bot.secret &&
      current.status !== 'error'
    const connection = shared
      ? current
      : new BotConnection({ ...bot, enabled: false, notify: false, ownerId: '' }, provider, {
          fetch: this.request,
          socket: this.socket,
          receive: async () => {}
        })
    const unsubscribe = connection.observeBinding(accept)
    return {
      get status() {
        return connection.status
      },
      close() {
        unsubscribe()
        if (!shared) connection.stop()
      }
    }
  }

  async notify(bot: RemoteBot, text: string, signal: AbortSignal) {
    if (!bot.notify || needsBotDestination(bot)) throw new Error('BOT_INVALID')
    const connection = this.connections.get(bot.platform)
    if (connection?.status === 'connected' && sameBinding(bot, connection.bot))
      return connection.notify(text, signal)
    // WeCom's smart bot can only push over its authenticated WebSocket.
    // Other services can also deliver while the event stream is offline.
    const transport = { fetch: this.request, signal }
    if (bot.platform === 'feishu' || bot.platform === 'qq')
      return sendChinaNotification(bot, transport, text)
    if (bot.platform === 'telegram' || bot.platform === 'discord')
      return sendWesternNotification(bot, transport, text)
    throw new Error('BOT_DELIVERY_FAILED')
  }

  /** Bind a replacement before changing persisted configuration. */
  async configure(config: RemoteConfig, commit: () => void) {
    validateRemote(config)
    const enabled = config.bots.filter(
      (b) => b.enabled || (b.mode === 'long' && b.platform === 'wecom' && b.notify)
    )
    const needsHttp = enabled.some((b) => b.mode !== 'long')
    const before = this.active
    let next = needsHttp ? before : undefined
    if (needsHttp && (!this.listening || this.port !== config.port)) {
      next = createServer({ requestTimeout: 10000, headersTimeout: 8000 }, (req, res) => {
        if (next !== this.active) return respond(res, { status: 503 })
        void this.receive(req, res).catch(() => respond(res, { status: 401 }))
      })
      next.maxConnections = 32
      try {
        await new Promise<void>((resolve, reject) => {
          next!.once('error', reject)
          next!.listen(config.port, '127.0.0.1', () => {
            next!.off('error', reject)
            resolve()
          })
        })
      } catch {
        throw new Error('BOT_LISTEN_FAILED')
      }
    }
    try {
      commit()
    } catch (error) {
      if (next !== before) next?.close()
      throw error
    }
    if (
      this.bots.length !== enabled.length ||
      enabled.some((bot) => !this.bots.some((old) => sameBinding(old, bot)))
    )
      this.generation = randomUUID()
    this.active = next
    this.port = config.port
    // Saving another platform must not reconnect an active socket or restart a poll.
    for (const [platform, connection] of this.connections) {
      const index = enabled.findIndex((b) => b.platform === platform)
      if (
        connection.status !== 'error' &&
        index >= 0 &&
        sameBinding(enabled[index], connection.bot)
      ) {
        enabled[index] = connection.bot
      } else {
        connection.stop()
        this.connections.delete(platform)
      }
    }
    this.bots = enabled
    for (const bot of enabled) {
      if (bot.mode !== 'long' || this.connections.has(bot.platform)) continue
      const connection = new BotConnection(bot, providers[bot.platform]!, {
        fetch: this.request,
        socket: this.socket,
        receive: (action) => this.handleAction(bot, action)
      })
      this.connections.set(bot.platform, connection)
    }
    if (before !== next) {
      before?.close()
      before?.closeAllConnections()
    }
  }

  close() {
    this.bots = []
    for (const connection of this.connections.values()) connection.stop()
    this.connections.clear()
    this.active?.close()
    this.active?.closeAllConnections()
    this.active = undefined
  }

  private async receive(req: IncomingMessage, res: ServerResponse) {
    if (
      req.headers.origin ||
      req.headers['sec-fetch-site'] ||
      !['POST', 'GET'].includes(req.method!)
    )
      return respond(res, { status: 403 })
    const url = new URL(req.url!, 'http://127.0.0.1')
    const bot = this.bots.find((b) => b.mode !== 'long' && url.pathname === '/bots/' + b.platform)
    if (!bot || (req.method !== 'POST' && bot.platform !== 'wecom'))
      return respond(res, { status: 404 })
    const input: BotRequest = {
      method: req.method!,
      url,
      headers: req.headers,
      raw: await readBody(req),
      fetch: this.request
    }
    const action = await (domestic(bot) ? chinaCallback(bot, input) : westernCallback(bot, input))
    await this.handleAction(bot, action, res)
  }

  private async handleAction(bot: RemoteBot, action: BotCallback, res?: ServerResponse) {
    if (!bot.enabled || !this.bots.includes(bot)) return respond(res, { status: 403 })
    if ('handshake' in action) return respond(res, action.handshake)
    if (
      !action.id ||
      typeof action.id !== 'string' ||
      action.id.length > 256 ||
      typeof action.text !== 'string' ||
      !action.text.trim() ||
      action.text.length > 4000 ||
      action.text.includes('\0')
    )
      return respond(res, { status: 400 })
    const key = createHash('sha256')
      .update(JSON.stringify([bot.platform, bot.appId, bot.ownerId, action.id]))
      .digest('hex')
    const now = Date.now()
    for (const [id, expires] of this.ids) if (expires <= now) this.ids.delete(id)
    if (this.ids.has(key)) return respond(res, action.ack ?? { status: 409 })
    if (this.busy.has(bot) || this.ids.size >= 2048) return respond(res, { status: 429 })
    this.ids.set(key, now + 11 * 60000)
    try {
      this.persist([...this.ids])
    } catch {
      this.ids.delete(key)
      return respond(res, { status: 503 })
    }
    if (action.ack) respond(res, action.ack)
    this.record?.(bot.platform, action.text, true)
    this.busy.add(bot)
    let finish: ((success: boolean) => void) | undefined
    try {
      const answer = await this.dispatch(
        this.generation + '/' + bot.platform,
        action.text.trim()
      ).catch(() => 'Desktop unavailable. Check /status before retrying.')
      if (!this.bots.includes(bot)) return respond(res, { status: 403 })
      finish = this.record?.(bot.platform, answer, false)
      respond(res, await action.reply(answer))
      finish?.(true)
    } catch {
      finish?.(false)
      console.warn('[bots] Reply failed', bot.platform)
      respond(res, { status: 502 })
    } finally {
      this.busy.delete(bot)
    }
  }
}
