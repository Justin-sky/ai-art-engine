import type { BotConnectionStatus, RemoteBot } from '@shared/bots'
import type { BotCallback } from './callback'

export type BotSender = (text: string, signal?: AbortSignal) => Promise<void>

export interface BotBindEvent {
  platform: RemoteBot['platform']
  appId?: string
  ownerId: string
  message: string
  createdAt: number
  /** Start the newly bound poller after this update, even within the same second. */
  telegramOffset?: number
}

export interface ConnectionContext {
  signal: AbortSignal
  ready: (notify?: BotSender) => void
  onBind?: (event: BotBindEvent) => void
  receive: (action: BotCallback) => Promise<void>
  fetch: typeof fetch
  socket: (url: string) => WebSocket
}

/** One authenticated session. The caller owns cancellation and retries. */
export type Connector = (bot: RemoteBot, ctx: ConnectionContext) => Promise<void>

/** A permanent configuration problem. Do not keep trying a rejected credential. */
export class ConnectionRejected extends Error {}
export class ConnectionRateLimited extends Error {}

export interface SocketSession {
  socket: WebSocket
  signal: AbortSignal
  end: (error?: unknown) => void
}

export function runSocket(
  ctx: ConnectionContext,
  url: string,
  setup: (session: SocketSession) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    ctx.signal.throwIfAborted()
    const target = new URL(url)
    if (target.protocol !== 'wss:' || target.username || target.password) throw new Error()
    const socket = ctx.socket(url)
    const controller = new AbortController()
    const stop = () => end()
    const end = (error?: unknown) => {
      if (controller.signal.aborted) return
      ctx.signal.removeEventListener('abort', stop)
      controller.abort()
      socket.onmessage = null
      socket.onopen = null
      if (socket.readyState < 2) socket.close()
      if (error) reject(error)
      else resolve()
    }
    ctx.signal.addEventListener('abort', stop, { once: true })
    try {
      socket.binaryType = 'arraybuffer'
      // Allow providers to classify terminal close codes before retrying.
      setup({ socket, signal: controller.signal, end })
      socket.addEventListener('close', stop, { once: true })
      socket.addEventListener('error', stop, { once: true })
    } catch (error) {
      end(error)
    }
  })
}

type Transport = Pick<ConnectionContext, 'fetch' | 'socket' | 'receive'>

export class BotConnection {
  status: BotConnectionStatus = 'connecting'
  private binding?: ConnectionContext['onBind']
  private attempt?: AbortController
  private timer?: ReturnType<typeof setTimeout>
  private stopped = false
  private failures = 0
  private sender?: BotSender

  constructor(
    readonly bot: RemoteBot,
    private readonly connector: Connector,
    private readonly transport: Transport
  ) {
    void this.connect()
  }

  observeBinding(accept: NonNullable<ConnectionContext['onBind']>) {
    this.binding = accept
    return () => {
      if (this.binding === accept) this.binding = undefined
    }
  }

  stop() {
    this.stopped = true
    this.binding = undefined
    this.sender = undefined
    clearTimeout(this.timer)
    this.attempt?.abort()
  }

  async notify(text: string, signal: AbortSignal) {
    if (!this.sender || this.stopped || this.attempt?.signal.aborted)
      throw new Error('BOT_DELIVERY_FAILED')
    signal.throwIfAborted()
    await this.sender(text, signal)
  }

  private async connect() {
    if (this.stopped) return
    const controller = new AbortController()
    this.attempt = controller
    const { signal } = controller
    this.status = 'connecting'
    this.timer = setTimeout(() => controller.abort(), 60_000)
    let onlineSince: number | undefined
    let limited = false
    let queued = 0
    let pending = Promise.resolve()
    // Keep an already authenticated connection alive during re-pairing.
    // Callbacks captured before cancellation or a retry must become inert.
    const currentBinding = () =>
      !signal.aborted && onlineSince !== undefined ? this.binding : undefined
    try {
      await this.connector(this.bot, {
        ...this.transport,
        signal,
        get onBind() {
          const accept = currentBinding()
          if (!accept) return undefined
          return (event: BotBindEvent) => {
            if (accept === currentBinding()) accept(event)
          }
        },
        ready: (notify) => {
          if (signal.aborted) return
          clearTimeout(this.timer)
          this.sender = notify
          onlineSince ??= Date.now()
          this.status = 'connected'
        },
        receive: async (action) => {
          if (!this.bot.enabled || signal.aborted || onlineSince === undefined || queued >= 16)
            return
          // Preserve order for quick sequences such as /use followed by /send.
          queued++
          const next = pending.then(() => {
            if (!signal.aborted) return this.transport.receive(action)
            return undefined
          })
          pending = next.catch(() => {})
          return next.finally(() => queued--)
        }
      })
    } catch (error) {
      // Errors from the transport may include request URLs or credentials.
      if (error instanceof ConnectionRejected && !signal.aborted) {
        this.status = 'error'
        return
      }
      limited = error instanceof ConnectionRateLimited
    } finally {
      this.sender = undefined
      clearTimeout(this.timer)
      controller.abort()
    }
    if (this.stopped) return
    this.status = 'retrying'
    if (onlineSince !== undefined && Date.now() - onlineSince >= 60_000) this.failures = 0
    const base = this.bot.platform === 'discord' ? 5000 : 1000
    const delay =
      (limited ? 60_000 : Math.min(60_000, base * 2 ** this.failures++)) + Math.random() * 1000
    this.timer = setTimeout(() => void this.connect(), delay)
  }
}
