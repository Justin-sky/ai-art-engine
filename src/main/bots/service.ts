import { app, ipcMain, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { IpcChannels } from '@shared/ipc'
import {
  botEvents,
  type BotChannelInput,
  type BotCommand,
  type BotMessage,
  type BotPlatform,
  type RemoteBot,
  type RemoteBotInput,
  type RemoteBotSettingsInput
} from '@shared/bots'
import {
  createBotHub,
  validateChannels,
  type BotDestination
} from '../../../packages/bots/index.mjs'
import { dshHome } from '../services/dshPaths'
import { getMainWindowRef } from '../mainWindowRef'
import { writeJsonAtomic } from '../repositories/jsonFile'
import { RemoteListener, validateRemote, type RemoteConfig } from './remote'
import { setBotPublisher } from './events'
import {
  channelsForSave,
  channelView,
  bindingDraft,
  migrateChannel,
  remoteForSave,
  remoteView
} from './config'
import { BotBinding } from './botBinding'
import { resumeTelegramPolling } from './westernConnections'

async function requireStorage() {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw new Error('BOT_STORAGE_UNAVAILABLE')
}

async function readPrivate<T>(file: string, fallback: T): Promise<T> {
  if (!existsSync(file)) return fallback
  await requireStorage()
  const { sealed } = JSON.parse(readFileSync(file, 'utf8'))
  const { result } = await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))
  return JSON.parse(result)
}

async function seal(value: unknown) {
  await requireStorage()
  const bytes = await safeStorage.encryptStringAsync(JSON.stringify(value))
  return { sealed: bytes.toString('base64') }
}

function notifyChanged() {
  getMainWindowRef()?.webContents.send(IpcChannels.BOT_MESSAGES_CHANGED)
}

type Page = { index: number; rows?: BotMessage[]; revision: number }

class Inbox {
  private pages: Page[] = []
  private pending = Promise.resolve()
  constructor(private readonly dir: string) {}

  // Keep the original messages.json as page zero. Pages never move, so a late
  // delivery receipt updates only the page containing that message.
  private file(page: Page) {
    return join(this.dir, page.index ? 'messages.' + page.index + '.json' : 'messages.json')
  }

  private async load(page: Page) {
    const rows = await readPrivate<BotMessage[]>(this.file(page), [])
    page.rows = rows.map((row) => (row.status === 'sending' ? { ...row, status: 'failed' } : row))
    return page.rows
  }

  async restore() {
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      const match = /^messages(?:\.([1-9]\d{0,11}))?\.json$/.exec(entry.name)
      if (entry.isFile() && match) this.pages.push({ index: Number(match[1] ?? 0), revision: 0 })
    }
    this.pages.sort((a, b) => b.index - a.index)
    if (this.pages.length) await this.load(this.pages[0])
  }

  async all() {
    const messages: BotMessage[] = []
    for (const page of this.pages.slice()) messages.push(...(page.rows ?? (await this.load(page))))
    return messages
  }

  clear() {
    for (const page of this.pages) {
      rmSync(this.file(page), { force: true })
      page.revision++
    }
    this.pages = []
    notifyChanged()
  }

  add(platform: BotMessage['platform'], text: string, kind: BotMessage['kind'], channel?: string) {
    const incoming = kind === 'command'
    const row: BotMessage = {
      id: randomUUID(),
      platform,
      text,
      kind,
      channel,
      createdAt: Date.now(),
      direction: incoming ? 'in' : 'out',
      status: incoming ? 'received' : 'sending'
    }
    let page = this.pages[0]
    if (!page?.rows || page.rows.length >= 500) {
      page = { index: (page?.index ?? -1) + 1, revision: 0, rows: [] }
      this.pages.unshift(page)
    }
    page.rows!.unshift(row)
    this.save(page)
    return (success: boolean) => {
      if (!this.pages.includes(page)) return
      row.status = success ? 'sent' : 'failed'
      this.save(page)
    }
  }

  private save(page: Page) {
    const revision = ++page.revision
    this.pending = this.pending
      .then(async () => {
        if (revision !== page.revision) return
        const data = await seal(page.rows)
        if (revision === page.revision) writeJsonAtomic(this.file(page), data)
      })
      .catch(() => console.warn('[bots] Message history could not be saved'))
    notifyChanged()
  }
}

export function registerBotService() {
  const dir = join(dshHome(), 'bots')
  const config = join(dir, 'settings.json')
  const seen = join(dir, 'receipts.json')
  const inbox = new Inbox(dir)
  const hub = createBotHub({
    onSend: (platform, name, text, test) =>
      inbox.add(platform, text, test ? 'test' : 'notification', name)
  })
  let channels: BotChannelInput[] = []
  let remote: RemoteConfig = { port: 8789, bots: [] }
  let loadError: Error | undefined
  let closed = false
  const waiting = new Map<string, (result: string) => void>()
  const listener = new RemoteListener(
    (binding, text) =>
      new Promise<string>((resolve, reject) => {
        const win = getMainWindowRef()
        if (!win || win.webContents.isLoading()) return reject()
        const id = randomUUID()
        const timeout = setTimeout(() => {
          waiting.delete(id)
          reject()
        }, 3600)
        waiting.set(id, (value) => {
          clearTimeout(timeout)
          waiting.delete(id)
          resolve(value)
        })
        const command: BotCommand = { text, binding, expiresAt: Date.now() + 3300 }
        win.webContents.send(IpcChannels.BOT_COMMAND, id, command)
      }),
    (ids) => writeJsonAtomic(seen, ids),
    globalThis.fetch,
    (platform, text, incoming) => inbox.add(platform, text, incoming ? 'command' : 'reply')
  )
  ipcMain.on(IpcChannels.BOT_REPLY, (e, id, result) => {
    if (e.sender !== getMainWindowRef()?.webContents || e.senderFrame !== e.sender.mainFrame) return
    if (typeof result === 'string' && result.length <= 2048) waiting.get(id)?.(result)
  })

  function destination(bot: RemoteBot): BotDestination {
    const filter = {
      enabled: bot.notify === true,
      events: bot.events ?? [...botEvents],
      includePreview: bot.includePreview === true
    }
    if (bot.outbound) return { ...bot.outbound, ...filter }
    return {
      id: 'bot-' + bot.platform,
      name: 'Bot',
      platform: bot.platform,
      ...filter,
      deliver: (text, signal) => listener.notify(bot, text, signal)
    }
  }
  function publish() {
    const targets = [...channels, ...remote.bots.filter((bot) => bot.notify).map(destination)]
    setBotPublisher(
      targets.some((c) => c.enabled) ? (info) => hub.publish(targets, info) : undefined
    )
  }
  function remoteViewState() {
    const bots = remote.bots.map((bot) => ({
      ...remoteView(bot),
      status: listener.status(bot.platform)
    }))
    return { port: remote.port, bots, listening: listener.listening }
  }
  let queue = (async () => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const saved = await readPrivate(config, { channels, remote })
    validateChannels(saved.channels)
    validateRemote(saved.remote)
    channels = saved.channels.map(migrateChannel)
    remote = saved.remote
    if (existsSync(seen)) listener.restore(JSON.parse(readFileSync(seen, 'utf8')))
    await inbox.restore().catch(() => console.warn('[bots] Message history unavailable'))
    if (closed) return
    publish()
    try {
      await listener.configure(remote, () => {})
    } catch (error) {
      // A busy callback port on restart must not take down outbound connections.
      if (!(error instanceof Error) || error.message !== 'BOT_LISTEN_FAILED') throw error
      const bots = remote.bots.filter((bot) => bot.mode === 'long')
      if (!closed && bots.length) await listener.configure({ ...remote, bots }, () => {})
      throw error
    }
  })().catch((error) => {
    if (error?.message !== 'BOT_LISTEN_FAILED')
      loadError = new Error(
        error?.message === 'BOT_STORAGE_UNAVAILABLE' ? error.message : 'BOT_STORAGE_ERROR'
      )
    console.warn('[bots] Settings or callback listener unavailable')
  })

  // Pairing completions and IPC saves share one queue and an atomic settings write.
  function serialize<R>(fn: () => R | Promise<R>) {
    const task = queue.then(async () => {
      if (loadError) throw loadError
      if (closed) throw new Error('BOT_INVALID')
      try {
        return await fn()
      } catch (error) {
        if (error instanceof Error && /^BOT_[A-Z_]+$/.test(error.message)) throw error
        throw new Error('BOT_STORAGE_ERROR')
      }
    })
    queue = task.then(
      () => {},
      () => {}
    )
    return task
  }

  async function saveRemote(next: RemoteConfig, active?: () => boolean) {
    validateRemote(next)
    const data = await seal({ channels, remote: next })
    await listener.configure(next, () => {
      if (closed || (active && !active())) throw new Error('BOT_INVALID')
      writeJsonAtomic(config, data)
    })
    remote = next
    publish()
  }

  const binding = new BotBinding(
    (bot, accept) => listener.observeBinding(bot, accept),
    (bot, active, telegramOffset) =>
      serialize(async () => {
        if (!active()) return
        if (bot.platform === 'telegram' && bot.enabled && telegramOffset !== undefined)
          resumeTelegramPolling(bot, telegramOffset)
        // Merge only the verified account into the latest saved settings.
        const bots = [...remote.bots]
        const index = bots.findIndex((row) => row.platform === bot.platform)
        bots[index < 0 ? bots.length : index] = bot
        await saveRemote({ port: remote.port, bots }, active)
      })
  )

  // Only the primary window can manage bots.
  function handle<T, R>(channel: string, fn: (arg: T) => R | Promise<R>) {
    ipcMain.handle(channel, (event, arg: T) => {
      if (
        event.sender !== getMainWindowRef()?.webContents ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error('BOT_INVALID')
      return serialize(() => fn(arg))
    })
  }
  handle(IpcChannels.BOT_MESSAGES_GET, () => inbox.all())
  handle(IpcChannels.BOT_MESSAGES_CLEAR, () => inbox.clear())
  handle(IpcChannels.BOT_CHANNELS_GET, () => channels.map(channelView))
  handle(IpcChannels.BOT_CHANNELS_SAVE, async (input: BotChannelInput[]) => {
    const next = channelsForSave(input, channels)
    writeJsonAtomic(config, await seal({ channels: next, remote }))
    channels = next
    publish()
    return channels.map(channelView)
  })
  handle(IpcChannels.BOT_CHANNEL_TEST, async (input: BotChannelInput) => {
    await hub.test(channelsForSave([input], channels)[0]!)
  })
  handle(IpcChannels.BOT_REMOTE_GET, remoteViewState)
  handle(IpcChannels.BOT_BIND_START, async (input: RemoteBotInput) => {
    const draft = bindingDraft(input, remote)
    await requireStorage()
    if (closed) throw new Error('BOT_INVALID')
    return binding.start(draft)
  })
  handle(IpcChannels.BOT_BIND_GET, (id: string) => binding.get(id))
  handle(IpcChannels.BOT_BIND_CANCEL, (id: string) => binding.cancel(id))
  handle(IpcChannels.BOT_NOTIFICATION_TEST, async (platform: BotPlatform) => {
    const bot = remote.bots.find((b) => b.platform === platform)
    if (!bot?.notify) throw new Error('BOT_INVALID')
    await hub.test(destination(bot))
  })
  handle(IpcChannels.BOT_REMOTE_SAVE, async (input: RemoteBotSettingsInput) => {
    const next = remoteForSave(input, remote)
    await saveRemote(next)
    binding.close()
    return remoteViewState()
  })
  app.once('will-quit', () => {
    closed = true
    binding.close()
    listener.close()
    setBotPublisher()
    void hub.close()
  })
}
