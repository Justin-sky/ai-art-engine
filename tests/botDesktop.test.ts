import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import protobuf from 'protobufjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BotBindingView } from '@shared/bots'
import { IpcChannels as ipc } from '@shared/ipc'
import { notifyBotApproval, notifyBotEvent } from '../src/main/bots/events'
import { registerBotService } from '../src/main/bots/service'

const desktop = vi.hoisted(() => ({
  home: '',
  available: true,
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  quit: () => {},
  contents: { mainFrame: {}, isLoading: () => false, send: vi.fn() }
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => desktop.home,
    once: (_event: string, fn: () => void) => {
      desktop.quit = fn
    }
  },
  ipcMain: {
    handle: desktop.handlers.set.bind(desktop.handlers),
    on: desktop.handlers.set.bind(desktop.handlers)
  },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => desktop.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async (text: string) => Buffer.from(text).reverse(),
    decryptStringAsync: async (bytes: Buffer) => ({ result: bytes.reverse().toString() })
  }
}))
vi.mock('../src/main/mainWindowRef', () => ({
  getMainWindowRef: () => ({ webContents: desktop.contents })
}))

const main = { sender: desktop.contents, senderFrame: desktop.contents.mainFrame }
const iframe = { ...main, senderFrame: {} }
const localFetch = globalThis.fetch
const send = vi.fn<typeof fetch>()
const bearer = 'my-personal-test-bearer'.repeat(2)
const channel = {
  id: 'ops',
  name: 'Ops',
  enabled: true,
  platform: 'webhook',
  events: ['approval'],
  includePreview: false
}
const credentials = {
  secret: 'private-key',
  key: 'url-private',
  endpoint: 'https://example.invalid/hook'
}
const file = (name: string) => join(desktop.home, 'dsh-harness', 'bots', name + '.json')
async function invoke(key: string, input?: unknown, event: object = main) {
  return desktop.handlers.get(key)!(event, input)
}
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}
function stubBotSockets(acknowledge = false) {
  const sockets: Socket[] = []
  class Socket extends EventTarget {
    readyState = 1
    onopen?: () => void
    onmessage?: (event: { data: string | Uint8Array }) => void
    constructor() {
      super()
      sockets.push(this)
    }
    push(data: object) {
      this.onmessage?.({ data: data instanceof Uint8Array ? data : JSON.stringify(data) })
    }
    send = vi.fn((raw: string) => {
      if (!acknowledge) return
      const { headers } = JSON.parse(raw)
      queueMicrotask(() => this.push({ headers, errcode: 0 }))
    })
    close() {
      this.readyState = 3
      this.dispatchEvent(new Event('close'))
    }
  }
  vi.stubGlobal('WebSocket', Socket)
  return sockets
}

const bindingDraft = {
  platform: 'feishu',
  mode: 'long',
  appId: 'cli_test',
  secret: 'private-app-key',
  ownerId: '',
  enabled: false,
  notify: true,
  events: ['approval']
}

const packet = protobuf
  .parse(
    `
  syntax = "proto2";
  message Header { required string key = 1; required string value = 2; }
  message Packet {
    required uint64 seq = 1; required uint64 log = 2;
    required int32 service = 3; required int32 method = 4;
    repeated Header headers = 5; optional bytes payload = 8;
  }
`
  )
  .root.lookupType('Packet')

function feishuGateway() {
  const sockets = stubBotSockets()
  send.mockImplementation(async () =>
    Response.json({ code: 0, data: { URL: 'wss://msg-frontier.feishu.cn/ws?service_id=1' } })
  )
  let seq = 0
  function push(ownerId: string, text: string, chat = 'p2p') {
    const time = String(Date.now())
    const payload = {
      schema: '2.0',
      header: {
        app_id: bindingDraft.appId,
        event_type: 'im.message.receive_v1',
        create_time: time
      },
      event: {
        sender: { sender_type: 'user', sender_id: { open_id: ownerId } },
        message: {
          message_id: 'om_' + ++seq,
          chat_type: chat,
          message_type: 'text',
          create_time: time,
          content: JSON.stringify({ text })
        }
      }
    }
    sockets.at(-1)!.push(
      packet
        .encode({
          seq,
          log: seq,
          service: 1,
          method: 1,
          headers: [{ key: 'type', value: 'event' }],
          payload: Buffer.from(JSON.stringify(payload))
        })
        .finish()
    )
  }
  const get = async (id: string) => (await invoke(ipc.BOT_BIND_GET, id)) as BotBindingView
  async function start(draft: object = bindingDraft) {
    const { id } = (await invoke(ipc.BOT_BIND_START, draft)) as BotBindingView
    await setImmediate()
    const socket = sockets.at(-1)!
    if (!socket.send.mock.calls.length) socket.onopen!()
    const waiting = await get(id)
    expect(waiting.status).toBe('waiting')
    expect(waiting.message).toMatch(/^绑定 [a-f0-9]{12}$/i)
    expect(JSON.stringify(waiting)).not.toContain(bindingDraft.secret)
    return { id, message: waiting.message!, socket }
  }
  return { sockets, push, start, get }
}

beforeEach(() => {
  desktop.home = mkdtempSync(join(tmpdir(), 'desktop-bot-'))
  desktop.available = true
  desktop.contents.send.mockReset()
  send.mockReset().mockImplementation(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', send)
  registerBotService()
})
afterEach(() => {
  desktop.quit()
  desktop.handlers.clear()
  vi.unstubAllGlobals()
  rmSync(desktop.home, { recursive: true, force: true })
})

describe('Desktop bot service', () => {
  it('only accepts the main frame and never falls back to cleartext storage', async () => {
    for (const event of [iframe, { ...main, sender: { ...main.sender } }]) {
      await expect(invoke(ipc.BOT_MESSAGES_GET, undefined, event)).rejects.toThrow('BOT_INVALID')
    }
    desktop.available = false
    await expect(invoke(ipc.BOT_CHANNELS_SAVE, [{ ...channel, ...credentials }])).rejects.toThrow(
      'BOT_STORAGE_UNAVAILABLE'
    )
    expect(existsSync(file('settings'))).toBe(false)
    expect(await invoke(ipc.BOT_CHANNELS_GET)).toEqual([])
  })

  it('keeps credentials out of IPC and tracks tests, failures and notification delivery', async () => {
    const view = [
      {
        ...channel,
        endpoint: credentials.endpoint,
        hasSecret: true,
        hasEndpoint: true,
        hasKey: true
      }
    ]
    expect(await invoke(ipc.BOT_CHANNELS_SAVE, [{ ...channel, ...credentials }])).toEqual(view)
    expect(readFileSync(file('settings'), 'utf8')).not.toMatch(/private-key|url-private/)
    desktop.quit()
    registerBotService()
    expect(await invoke(ipc.BOT_CHANNELS_GET)).toEqual(view)
    await expect(
      invoke(ipc.BOT_CHANNEL_TEST, { ...channel, endpoint: 'https://other.invalid' })
    ).rejects.toThrow(/^BOT_SECRET_REQUIRED$/)
    expect(send).not.toHaveBeenCalled()
    await invoke(ipc.BOT_CHANNEL_TEST, channel)
    expect(send).toHaveBeenCalledWith(
      credentials.endpoint + '?key=url-private',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ' + credentials.secret })
      })
    )
    send.mockRejectedValueOnce(new Error(credentials.secret))
    await expect(invoke(ipc.BOT_CHANNEL_TEST, channel)).rejects.toThrow(/^BOT_DELIVERY_FAILED$/)
    const delivery = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(delivery.promise)
    notifyBotApproval('approval-id')
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toMatchObject([
      { kind: 'notification', status: 'sending', channel: 'Ops' },
      { kind: 'test', status: 'failed' },
      { kind: 'test', status: 'sent' }
    ])
    delivery.resolve(new Response(null, { status: 204 }))
    await vi.waitFor(async () => {
      const rows = await invoke(ipc.BOT_MESSAGES_GET)
      expect(rows).toMatchObject([{ status: 'sent' }, {}, {}])
      expect(JSON.stringify(rows)).not.toMatch(/private-key|url-private/)
    })
    await invoke(ipc.BOT_MESSAGES_CLEAR)
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
    expect(existsSync(file('messages'))).toBe(false)
  })

  it('splits old addresses, keeps unrecognized private paths hidden and reuses the stored key', async () => {
    await invoke(ipc.BOT_CHANNELS_GET)
    desktop.quit()
    const endpoint = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send'
    const legacy = { ...channel, endpoint: endpoint + '?key=original-value', platform: 'wecom' }
    const opaque = {
      ...channel,
      id: 'opaque',
      endpoint: 'https://example.invalid/opaque-credential'
    }
    const old = { channels: [legacy, opaque], remote: { port: 8789, bots: [] } }
    const sealed = Buffer.from(JSON.stringify(old)).reverse().toString('base64')
    writeFileSync(file('settings'), JSON.stringify({ sealed }))
    registerBotService()
    const views = await invoke(ipc.BOT_CHANNELS_GET)
    expect(views).toMatchObject([
      { platform: 'wecom', endpoint, hasKey: true, hasSecret: false },
      { platform: 'webhook', hasEndpoint: true, hasKey: false }
    ])
    expect(JSON.stringify(views)).not.toMatch(/original-value|opaque-credential/)
    const edit = { ...channel, platform: 'wecom', endpoint }
    send.mockResolvedValueOnce(Response.json({ errcode: 0 }))
    await invoke(ipc.BOT_CHANNEL_TEST, edit)
    expect(send.mock.calls[0][0]).toBe(legacy.endpoint)
    expect(await invoke(ipc.BOT_CHANNELS_SAVE, [edit, { ...channel, id: 'opaque' }])).toEqual(views)
    send.mockResolvedValueOnce(Response.json({ errcode: 0 }))
    await invoke(ipc.BOT_CHANNEL_TEST, { ...edit, key: 'changed' })
    expect(send.mock.calls[1][0]).toBe(endpoint + '?key=changed')
  })

  it('does not carry a saved URL key to another address and allows explicit removal', async () => {
    const endpoint = 'https://example.invalid/hook'
    const row = { ...channel, endpoint }
    await invoke(ipc.BOT_CHANNELS_SAVE, [{ ...row, key: 'private-query' }])
    await expect(
      invoke(ipc.BOT_CHANNEL_TEST, { ...row, endpoint: 'https://other.invalid/hook' })
    ).rejects.toThrow('BOT_SECRET_REQUIRED')
    expect(send).not.toHaveBeenCalled()
    const saved = await invoke(ipc.BOT_CHANNELS_SAVE, [{ ...row, key: '' }])
    expect(saved).toMatchObject([{ endpoint, hasKey: false }])
    await invoke(ipc.BOT_CHANNEL_TEST, row)
    expect(send.mock.calls[0][0]).toBe(endpoint)
  })

  it('preserves older messages and late delivery updates across encrypted pages and restarts', async () => {
    await invoke(ipc.BOT_CHANNELS_SAVE, [{ ...channel, ...credentials }])
    const first = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(first.promise)
    for (let i = 0; i <= 500; i++) {
      notifyBotApproval('job-' + i)
      if (i % 50 === 0) await setImmediate()
    }
    first.resolve(new Response(null, { status: 204 }))
    await setImmediate()
    for (const page of ['messages', 'messages.1']) {
      const content = readFileSync(file(page), 'utf8')
      expect(JSON.parse(content).sealed).toBeTruthy()
      expect(content).not.toContain('job-')
    }
    desktop.quit()
    registerBotService()
    const messages = await invoke(ipc.BOT_MESSAGES_GET)
    expect(messages).toHaveLength(501)
    expect(messages).toHaveProperty('0.text', expect.stringContaining('job-500'))
    expect(messages).toHaveProperty('500.text', expect.stringContaining('job-0'))
    expect(messages).toHaveProperty('500.status', 'sent')
    const last = Promise.withResolvers<Response>()
    send.mockReturnValueOnce(last.promise)
    notifyBotApproval('pending')
    await invoke(ipc.BOT_MESSAGES_CLEAR)
    last.resolve(new Response(null, { status: 204 }))
    await setImmediate()
    expect(existsSync(file('messages'))).toBe(false)
    expect(existsSync(file('messages.1'))).toBe(false)
    expect(existsSync(file('settings'))).toBe(true)
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
  })

  it('persists long mode, redacts credentials, keeps HTTP routes isolated and stops on disable', async () => {
    const port = await freePort()
    const bot = {
      enabled: true,
      mode: 'long',
      platform: 'feishu',
      ownerId: 'ou_test',
      appId: 'cli_test'
    }
    const { sockets } = feishuGateway()
    const save = (bots: object[]) => invoke(ipc.BOT_REMOTE_SAVE, { port, bots })
    const get = () => invoke(ipc.BOT_REMOTE_GET)
    expect(await save([{ ...bot, secret: 'dummy-app-secret' }])).toMatchObject({
      listening: false,
      bots: [{ ...bot, status: 'connecting', hasSecret: true }]
    })
    expect(readFileSync(file('settings'), 'utf8')).not.toContain('dummy-app-secret')
    await setImmediate()
    sockets[0].onopen!()
    expect(await get()).toMatchObject({ bots: [{ status: 'connected' }] })
    expect(JSON.stringify(await get())).not.toContain('dummy-app-secret')
    const hook = { platform: 'webhook', enabled: true, ownerId: '', secret: bearer }
    expect(await save([bot, hook])).toMatchObject({
      listening: true,
      bots: [{ status: 'connected' }, {}]
    })
    expect(sockets).toHaveLength(1)
    const hidden = await localFetch('http://127.0.0.1:' + port + '/bots/feishu', {
      method: 'POST',
      headers: { Connection: 'close' },
      body: '{}'
    })
    expect(hidden.status).toBe(404)
    expect(await save([bot])).toMatchObject({ listening: false })
    desktop.quit()
    expect(sockets[0].readyState).toBe(3)
    registerBotService()
    expect(await get()).toMatchObject({ bots: [{ ...bot, hasSecret: true }] })
    await setImmediate()
    expect(sockets).toHaveLength(2)
    sockets[1].onopen!()
    await expect(save([{ ...bot, mode: 'callback' }])).rejects.toThrow('BOT_INVALID')
    expect(sockets[1].readyState).toBe(1)
    await save([{ ...bot, enabled: false }])
    expect(sockets[1].readyState).toBe(3)
    expect(send).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(await get())).not.toContain('connected')
  })

  it('binds one verified Feishu sender, saves only the chosen options and keeps the code out of history', async () => {
    const { start, get, push } = feishuGateway()
    await expect(invoke(ipc.BOT_BIND_START, bindingDraft, iframe)).rejects.toThrow('BOT_INVALID')
    const { id, message } = await start()
    await expect(invoke(ipc.BOT_BIND_GET, id, iframe)).rejects.toThrow('BOT_INVALID')
    push('ou_other', '/list')
    push('ou_other', message.slice(0, -1) + (message.endsWith('0') ? '1' : '0'))
    push('ou_other', message, 'group')
    await setImmediate()
    expect((await get(id)).status).toBe('waiting')
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({ bots: [] })

    push('ou_matched', message)
    push('ou_other', message)
    await vi.waitFor(async () => {
      expect(await get(id)).toMatchObject({ status: 'bound', ownerId: 'ou_matched' })
    })
    const status = await get(id)
    expect(status.message).toBeUndefined()
    const view = await invoke(ipc.BOT_REMOTE_GET)
    expect(view).toMatchObject({
      listening: false,
      bots: [
        {
          platform: 'feishu',
          mode: 'long',
          ownerId: 'ou_matched',
          hasSecret: true,
          enabled: false,
          notify: true,
          events: ['approval']
        }
      ]
    })
    const exposed = JSON.stringify([status, view, desktop.contents.send.mock.calls])
    expect(exposed).not.toContain(bindingDraft.secret)
    expect(exposed).not.toContain(message.split(' ')[1])
    expect(desktop.contents.send.mock.calls.some(([key]) => key === ipc.BOT_COMMAND)).toBe(false)
    expect(send).toHaveBeenCalledOnce()
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
    const { sealed } = JSON.parse(readFileSync(file('settings'), 'utf8'))
    expect(Buffer.from(sealed, 'base64').reverse().toString()).not.toContain(message.split(' ')[1])
    desktop.quit()
    registerBotService()
    expect(await invoke(ipc.BOT_REMOTE_GET)).toEqual(view)
  })

  it('discards a cancelled temporary binding and prevents its code from authorizing another attempt', async () => {
    const { start, get, push } = feishuGateway()
    const first = await start()
    await expect(invoke(ipc.BOT_BIND_CANCEL, first.id, iframe)).rejects.toThrow('BOT_INVALID')
    await invoke(ipc.BOT_BIND_CANCEL, first.id)
    expect((await get(first.id)).status).toBe('cancelled')
    expect(first.socket.readyState).toBe(3)
    const second = await start()
    expect(second.id).not.toBe(first.id)
    push('ou_other', first.message)
    await setImmediate()
    expect((await get(second.id)).status).toBe('waiting')
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({ bots: [] })
    await invoke(ipc.BOT_BIND_CANCEL, second.id)
    expect(second.socket.readyState).toBe(3)
    expect(existsSync(file('settings'))).toBe(false)
  })

  it.each([
    { platform: 'wecom', appId: 'bot-123', owner: 'my.name' },
    { platform: 'qq', appId: '1234', owner: 'peer_123' },
    { platform: 'discord', appId: undefined, owner: '123456789012345678' }
  ])(
    'binds $platform over its native connection without replacing other accounts',
    async ({ platform, appId, owner }) => {
      const sockets = stubBotSockets()
      const secret = 'mock-private-bot-token'
      const other = { ...bindingDraft, ownerId: 'ou_keep' }
      await invoke(ipc.BOT_REMOTE_SAVE, { port: 8877, bots: [other] })
      send.mockImplementation(async (address) => {
        const path = new URL(String(address)).pathname
        if (path === '/app/getAppAccessToken')
          return Response.json({ access_token: 'mock', expires_in: '7200' })
        if (path === '/gateway') return Response.json({ url: 'wss://api.sgroup.qq.com/ws' })
        if (path === '/api/v10/channels/555')
          return Response.json({ id: '555', type: 1, recipients: [{ id: owner }] })
        throw new Error('Unexpected request')
      })
      const payload = { ...bindingDraft, platform, appId, secret, ownerId: 'ignored' }
      const { id } = (await invoke(ipc.BOT_BIND_START, payload)) as BotBindingView
      await setImmediate()
      const ws = sockets[0]!
      if (platform === 'wecom') {
        ws.onopen!()
        const { headers } = JSON.parse(ws.send.mock.calls[0]![0])
        ws.push({ headers, errcode: 0 })
      } else {
        ws.push({ op: 10, d: { heartbeat_interval: 45000 } })
        ws.push({ op: 0, t: 'READY', s: 1, d: { session_id: 'sid' } })
      }
      const status = (await invoke(ipc.BOT_BIND_GET, id)) as BotBindingView
      expect(status.status).toBe('waiting')
      expect(status.message).toBeTruthy()
      const content = status.message!
      const timestamp = new Date().toISOString()
      if (platform === 'wecom') {
        ws.push({
          cmd: 'aibot_msg_callback',
          headers: { req_id: 'id1' },
          body: {
            msgid: 'm1',
            aibotid: appId,
            chattype: 'single',
            from: { userid: owner },
            msgtype: 'text',
            text: { content }
          }
        })
      } else if (platform === 'qq') {
        ws.push({
          op: 0,
          t: 'C2C_MESSAGE_CREATE',
          s: 2,
          d: { id: 'm2', timestamp, author: { user_openid: owner }, content }
        })
      } else {
        ws.push({
          op: 0,
          t: 'MESSAGE_CREATE',
          s: 2,
          d: { id: '111', type: 0, channel_id: '555', timestamp, author: { id: owner }, content }
        })
      }
      await vi.waitFor(async () =>
        expect(await invoke(ipc.BOT_BIND_GET, id)).toMatchObject({
          status: 'bound',
          ownerId: owner
        })
      )
      expect(ws.readyState).toBe(3)
      const saved = await invoke(ipc.BOT_REMOTE_GET)
      expect(saved).toMatchObject({
        port: 8877,
        bots: [
          { platform: 'feishu', ownerId: 'ou_keep' },
          {
            platform,
            enabled: false,
            notify: true,
            ownerId: owner,
            hasSecret: true,
            events: ['approval']
          }
        ]
      })
      expect(JSON.stringify(saved)).not.toContain(secret)
      expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
      expect(sockets).toHaveLength(platform === 'wecom' ? 2 : 1)
    }
  )

  it('hands Telegram polling off after the binding message and reuses the live poller on rebind', async () => {
    const poll = Promise.withResolvers<Response>()
    const live = Promise.withResolvers<Response>()
    send
      .mockResolvedValueOnce(Response.json({ ok: true, result: [] }))
      .mockReturnValueOnce(poll.promise)
      .mockReturnValue(live.promise)
    const draft = {
      platform: 'telegram',
      mode: 'long',
      secret: '123:token',
      enabled: true,
      notify: false,
      ownerId: ''
    }
    const { id } = (await invoke(ipc.BOT_BIND_START, draft)) as BotBindingView
    await setImmediate()
    const { message } = (await invoke(ipc.BOT_BIND_GET, id)) as BotBindingView
    expect(message).toBeTruthy()
    const incoming = {
      from: { id: 321, is_bot: false },
      chat: { type: 'private', id: 321 },
      date: Math.floor(Date.now() / 1000)
    }
    poll.resolve(
      Response.json({
        ok: true,
        result: [
          { update_id: 40, message: { ...incoming, text: '/list' } },
          { update_id: 41, message: { ...incoming, text: message } }
        ]
      })
    )
    await vi.waitFor(async () =>
      expect(await invoke(ipc.BOT_BIND_GET, id)).toMatchObject({ status: 'bound', ownerId: '321' })
    )
    expect(send).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(send.mock.calls[2]![1]!.body))).toMatchObject({ offset: 42 })
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
    live.resolve(Response.json({ ok: true, result: [] }))
    // Keep the live listener on a single pending request.
    send.mockReturnValue(new Promise(() => {}))
    await setImmediate()
    const again = (await invoke(ipc.BOT_BIND_START, {
      ...draft,
      secret: undefined
    })) as BotBindingView
    expect(again.status).toBe('waiting')
    expect(again.message).not.toBe(message)
    await invoke(ipc.BOT_BIND_CANCEL, again.id)
    expect(send).toHaveBeenCalledTimes(4)
    expect(send.mock.calls[3]![1]!.signal!.aborted).toBe(false)
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({
      bots: [
        { platform: 'telegram', ownerId: '321', enabled: true, notify: false, status: 'connected' }
      ]
    })
  })

  it('retains the prior Feishu owner and live socket when storing the new binding fails', async () => {
    const { start, get, push } = feishuGateway()
    const current = { ...bindingDraft, ownerId: 'ou_original', enabled: true }
    await invoke(ipc.BOT_REMOTE_SAVE, { port: 8789, bots: [current] })
    const saved = readFileSync(file('settings'), 'utf8')
    const { id, message, socket } = await start({ ...bindingDraft, secret: undefined })
    desktop.available = false
    push('ou_replacement', message)
    await vi.waitFor(async () => expect((await get(id)).status).toBe('error'))
    desktop.available = true
    expect((await get(id)).message).toBeUndefined()
    expect(readFileSync(file('settings'), 'utf8')).toBe(saved)
    expect(socket.readyState).toBe(1)
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({
      bots: [{ ownerId: 'ou_original', enabled: true, status: 'connected' }]
    })
  })

  it('uses the live Feishu connection to rebind and keeps the old owner until the private code matches', async () => {
    const { start, get, push, sockets } = feishuGateway()
    const current = { ...bindingDraft, ownerId: 'ou_old', enabled: true }
    const other = { platform: 'webhook', enabled: false, ownerId: '', secret: bearer }
    await invoke(ipc.BOT_REMOTE_SAVE, { port: 8789, bots: [current, other] })
    await setImmediate()
    sockets[0].onopen!()
    const draft = { ...current, secret: undefined, ownerId: '' }
    await expect(invoke(ipc.BOT_BIND_START, { ...draft, appId: 'cli_different' })).rejects.toThrow()
    const first = await start(draft)
    await invoke(ipc.BOT_BIND_CANCEL, first.id)
    expect(first.socket.readyState).toBe(1)
    const { id, message } = await start(draft)
    expect(sockets).toHaveLength(1)
    expect(send).toHaveBeenCalledOnce()
    push('ou_old', first.message)
    await setImmediate()
    expect((await get(id)).status).toBe('waiting')
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({ bots: [{ ownerId: 'ou_old' }, {}] })
    push('ou_new', message)
    await vi.waitFor(async () => expect((await get(id)).status).toBe('bound'))
    expect(await invoke(ipc.BOT_REMOTE_GET)).toMatchObject({
      bots: expect.arrayContaining([
        expect.objectContaining({
          platform: 'feishu',
          ownerId: 'ou_new',
          enabled: true,
          notify: true,
          hasSecret: true
        }),
        expect.objectContaining({ platform: 'webhook', enabled: false, hasSecret: true })
      ])
    })
  })

  it('lets a single Feishu bot switch between remote, notification, both and off without another endpoint', async () => {
    const sockets = stubBotSockets()
    send.mockImplementation(async (address) => {
      const path = new URL(String(address)).pathname
      if (path === '/callback/ws/endpoint')
        return Response.json({
          code: 0,
          data: { URL: 'wss://msg-frontier.feishu.cn/ws?service_id=1' }
        })
      if (path === '/open-apis/auth/v3/tenant_access_token/internal')
        return Response.json({ code: 0, tenant_access_token: 'fake-tenant' })
      if (path === '/open-apis/im/v1/messages') return Response.json({ code: 0 })
      throw new Error('Unexpected endpoint')
    })
    const port = await freePort()
    const bot = {
      platform: 'feishu',
      mode: 'long',
      appId: 'cli_1',
      ownerId: 'ou_1',
      enabled: false,
      notify: true,
      events: ['approval']
    }
    const save = (values: object) =>
      invoke(ipc.BOT_REMOTE_SAVE, { port, bots: [{ ...bot, ...values }] })
    const test = () => invoke(ipc.BOT_NOTIFICATION_TEST, 'feishu')
    expect(await save({ secret: 'app-key' })).toMatchObject({
      listening: false,
      bots: [{ ...bot, hasSecret: true }]
    })
    expect(await invoke(ipc.BOT_CHANNELS_GET)).toEqual([])
    await test()
    expect(sockets).toHaveLength(0)
    expect(send).toHaveBeenCalledTimes(2)
    const sent = (n: number) => JSON.parse(String(send.mock.calls[n][1]?.body))
    expect(sent(0)).toEqual({ app_id: 'cli_1', app_secret: 'app-key' })
    expect(sent(1)).toMatchObject({ receive_id: 'ou_1', msg_type: 'text' })
    expect(await save({ enabled: true, notify: false })).toMatchObject({
      bots: [{ status: 'connecting' }]
    })
    await setImmediate()
    sockets[0].onopen!()
    await expect(test()).rejects.toThrow('BOT_INVALID')
    notifyBotApproval('muted')
    expect(send).toHaveBeenCalledTimes(3)
    const both = await save({ enabled: true })
    expect(both).toMatchObject({ bots: [{ enabled: true, notify: true, status: 'connected' }] })
    expect(JSON.stringify(both)).not.toContain('app-key')
    notifyBotApproval('deliver')
    await setImmediate()
    expect(sent(4).content).toContain('deliver')
    await save({ enabled: true, events: ['completed'], includePreview: false })
    notifyBotApproval('filtered')
    const event = { sessionId: 's1', runId: 'r1' }
    notifyBotEvent({ ...event, type: 'final', text: 'sensitive preview' })
    notifyBotEvent({ ...event, type: 'done' })
    await setImmediate()
    expect(send).toHaveBeenCalledTimes(7)
    expect(sent(6).content).not.toContain('sensitive preview')
    expect(sockets).toHaveLength(1)
    expect(sockets[0].readyState).toBe(1)
    expect(await save({ notify: false, events: [] })).toMatchObject({
      bots: [{ notify: false, enabled: false, events: ['completed'] }]
    })
    expect(sockets[0].readyState).toBe(3)
    notifyBotApproval('disabled')
    expect(send).toHaveBeenCalledTimes(7)
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toMatchObject([
      { kind: 'notification', status: 'sent' },
      { kind: 'notification', status: 'sent' },
      { kind: 'test', status: 'sent' }
    ])
    expect(desktop.contents.send.mock.calls.some(([event]) => event === ipc.BOT_COMMAND)).toBe(
      false
    )
  })

  it('preserves one embedded callback notification destination without leaking its key or granting control', async () => {
    const port = await freePort()
    const bot = {
      platform: 'webhook',
      mode: 'callback',
      enabled: false,
      notify: true,
      ownerId: '',
      events: ['approval']
    }
    const save = (values: object) =>
      invoke(ipc.BOT_REMOTE_SAVE, { port, bots: [{ ...bot, ...values }] })
    const test = () => invoke(ipc.BOT_NOTIFICATION_TEST, 'webhook')
    await expect(save({})).rejects.toThrow('BOT_INVALID')
    const view = await save({ outbound: { ...channel, ...credentials } })
    expect(view).toMatchObject({
      listening: false,
      bots: [
        {
          ...bot,
          hasSecret: false,
          outbound: { hasKey: true, hasSecret: true, endpoint: credentials.endpoint }
        }
      ]
    })
    expect(JSON.stringify(view)).not.toMatch(/private-key|url-private/)
    expect(await invoke(ipc.BOT_CHANNELS_GET)).toEqual([])
    await test()
    expect(send.mock.calls[0][0]).toBe(credentials.endpoint + '?key=url-private')
    await expect(save({ enabled: true })).rejects.toThrow('BOT_INVALID')
    await expect(
      save({ outbound: { ...channel, endpoint: 'https://another.invalid' } })
    ).rejects.toThrow('BOT_SECRET_REQUIRED')
    expect(await save({ enabled: true, secret: bearer, notify: false })).toMatchObject({
      listening: true
    })
    await expect(test()).rejects.toThrow('BOT_INVALID')
    expect(await save({})).toMatchObject({ listening: false })
    desktop.quit()
    registerBotService()
    await test()
    expect(send.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: 'Bearer ' + credentials.secret
    })
    expect(JSON.stringify(await invoke(ipc.BOT_REMOTE_GET))).not.toContain(bearer)
  })

  it('uses an authenticated WeCom socket for notifications only without accepting commands', async () => {
    const port = await freePort()
    const bot = {
      platform: 'wecom',
      mode: 'long',
      enabled: false,
      notify: true,
      appId: 'bot-1',
      ownerId: 'owner',
      secret: 'abc'
    }
    const sockets = stubBotSockets(true)
    const save = (values: object) =>
      invoke(ipc.BOT_REMOTE_SAVE, { port, bots: [{ ...bot, ...values }] })
    expect(await save({})).toMatchObject({ listening: false })
    const ws = sockets[0]
    ws.onopen!()
    await setImmediate()
    ws.push({
      cmd: 'aibot_msg_callback',
      headers: { req_id: 'incoming' },
      body: {
        msgid: 'request',
        aibotid: bot.appId,
        chattype: 'single',
        from: { userid: bot.ownerId },
        msgtype: 'text',
        text: { content: '/list' }
      }
    })
    await invoke(ipc.BOT_NOTIFICATION_TEST, 'wecom')
    expect(send).not.toHaveBeenCalled()
    expect(ws.send).toHaveBeenCalledTimes(2)
    expect(JSON.parse(ws.send.mock.calls[1][0])).toMatchObject({
      cmd: 'aibot_send_msg',
      body: { chatid: 'owner' }
    })
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toMatchObject([{ kind: 'test', status: 'sent' }])
    expect(desktop.contents.send.mock.calls.some(([event]) => event === ipc.BOT_COMMAND)).toBe(
      false
    )
    await save({ notify: false })
    expect(ws.readyState).toBe(3)
  })

  it('authenticates loopback commands, restores sealed history, rejects replays and unbinds on disable', async () => {
    const port = await freePort()
    const bot = { platform: 'webhook', ownerId: '', enabled: true }
    const settings = await invoke(ipc.BOT_REMOTE_SAVE, { port, bots: [{ ...bot, secret: bearer }] })
    expect(settings).toMatchObject({ port, listening: true, bots: [{ ...bot, hasSecret: true }] })
    expect(JSON.stringify(settings)).not.toContain(bearer)
    const post = (token = bearer) =>
      localFetch('http://127.0.0.1:' + port + '/bots/webhook', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Connection: 'close'
        },
        body: JSON.stringify({ id: 'req-1', text: '/status' })
      })
    const commands = vi.fn()
    desktop.contents.send.mockImplementation((key, id, payload) => {
      if (key !== ipc.BOT_COMMAND) return
      commands(payload)
      const reply = desktop.handlers.get(ipc.BOT_REPLY)!
      reply(iframe, id, 'wrong frame')
      reply(main, id, 'private reply')
    })
    expect((await post('invalid')).status).toBe(401)
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual([])
    expect(await (await post()).json()).toEqual({ text: 'private reply' })
    expect(commands).toHaveBeenCalledWith(
      expect.objectContaining({ text: '/status', binding: expect.stringMatching(/\/webhook$/) })
    )
    expect(desktop.contents.send).toHaveBeenCalledWith(ipc.BOT_MESSAGES_CHANGED)
    expect((await post()).status).toBe(409)
    const messages = await invoke(ipc.BOT_MESSAGES_GET)
    expect(messages).toMatchObject([
      { kind: 'reply', direction: 'out', status: 'sent', text: 'private reply' },
      { kind: 'command', direction: 'in', status: 'received', text: '/status' }
    ])
    for (const name of ['settings', 'messages', 'receipts']) {
      const content = readFileSync(file(name), 'utf8')
      expect(content).not.toContain(bearer)
      expect(content).not.toMatch(/private reply|\/status|req-1/)
      if (name !== 'receipts') expect(JSON.parse(content).sealed).toBeTruthy()
    }
    desktop.quit()
    registerBotService()
    expect(await invoke(ipc.BOT_MESSAGES_GET)).toEqual(messages)
    await invoke(ipc.BOT_MESSAGES_CLEAR)
    expect(existsSync(file('receipts'))).toBe(true)
    expect((await post()).status).toBe(409)
    expect(commands).toHaveBeenCalledTimes(1)
    const disabled = await invoke(ipc.BOT_REMOTE_SAVE, { port, bots: [{ ...bot, enabled: false }] })
    expect(disabled).toMatchObject({ listening: false })
    await expect(post()).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})
