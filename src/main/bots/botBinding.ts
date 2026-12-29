import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  BOT_BIND_PREFIX,
  BOT_BIND_MESSAGE,
  supportsBotBinding,
  type BotConnectionStatus,
  type BotBindingView,
  type RemoteBot
} from '@shared/bots'
import type { BotBindEvent } from './connection'
import { validBotOwner } from './identity'

type Observe = (
  bot: RemoteBot,
  accept: (event: BotBindEvent) => void
) => {
  readonly status: BotConnectionStatus
  close(): void
}

type Save = (bot: RemoteBot, active: () => boolean, telegramOffset?: number) => Promise<void>

const lifetime = 5 * 60_000
const cancelled = (id: string): BotBindingView => ({ id, status: 'cancelled', expiresAt: 0 })

/** One challenge per desktop, only in memory. No user identity or permissions
 * change until the matching direct message arrives and storage commits. */
export class BotBinding {
  private result?: BotBindingView
  private pending?: {
    id: string
    start: number
    code: string
    socket: ReturnType<Observe>
    timer: ReturnType<typeof setTimeout>
  }

  constructor(
    private observe: Observe,
    private save: Save
  ) {}

  start(bot: RemoteBot): BotBindingView {
    if (!supportsBotBinding(bot)) throw new Error('BOT_INVALID')
    this.close()
    const id = randomUUID()
    const start = Date.now()
    const code = randomBytes(6).toString('hex').toUpperCase()
    const socket = this.observe(bot, (event) => this.accept(id, bot, event))
    const timer = setTimeout(() => {
      if (this.pending?.id === id) this.finish('expired')
    }, lifetime)
    this.pending = { id, start, code, socket, timer }
    this.result = { id, status: 'connecting', expiresAt: start + lifetime }
    return this.get(id)
  }

  get(id: string): BotBindingView {
    const state = this.result
    if (!state || id !== state.id) return cancelled(id)
    const pending = this.pending
    if (pending) {
      if (Date.now() >= state.expiresAt) this.finish('expired')
      else if (pending.socket.status === 'error') this.finish('error')
      else if (pending.socket.status === 'connected') {
        state.status = 'waiting'
        return { ...state, message: BOT_BIND_PREFIX + ' ' + pending.code }
      } else state.status = 'connecting'
    }
    return { ...state }
  }

  cancel(id: string): BotBindingView {
    if (this.result?.id === id && (this.pending || this.result.status === 'saving')) {
      this.finish('cancelled')
    }
    return this.get(id)
  }

  close() {
    if (this.result) this.cancel(this.result.id)
  }

  private finish(status: BotBindingView['status']) {
    const current = this.pending
    this.pending = undefined
    if (this.result) this.result.status = status
    if (current) {
      clearTimeout(current.timer)
      current.socket.close()
    }
  }

  private accept(id: string, bot: RemoteBot, event: BotBindEvent) {
    const pending = this.pending
    const state = this.result
    if (!pending || pending.id !== id || state?.status !== 'waiting') return
    if (Date.now() >= state.expiresAt) return this.finish('expired')
    if (
      pending.socket.status !== 'connected' ||
      event.platform !== bot.platform ||
      event.appId !== bot.appId ||
      !validBotOwner(bot.platform, event.ownerId) ||
      (bot.platform === 'feishu' && !/^ou_[\w-]+$/.test(event.ownerId)) ||
      (bot.platform === 'telegram' &&
        (!Number.isSafeInteger(event.telegramOffset) || (event.telegramOffset ?? 0) <= 0)) ||
      !Number.isFinite(event.createdAt) ||
      event.createdAt < Math.floor(pending.start / 1000) * 1000 ||
      event.createdAt >= state.expiresAt ||
      typeof event.message !== 'string'
    )
      return
    const code = BOT_BIND_MESSAGE.exec(event.message.trim())?.[1]
    if (!code || !timingSafeEqual(Buffer.from(code.toUpperCase()), Buffer.from(pending.code)))
      return

    // Consume before any asynchronous work. Duplicate deliveries cannot bind twice.
    this.finish('saving')
    const active = () => this.result === state && state.status === 'saving'
    void this.save({ ...bot, ownerId: event.ownerId }, active, event.telegramOffset).then(
      () => {
        if (active()) {
          state.ownerId = event.ownerId
          state.status = 'bound'
        }
      },
      () => {
        if (active()) state.status = 'error'
      }
    )
  }
}
