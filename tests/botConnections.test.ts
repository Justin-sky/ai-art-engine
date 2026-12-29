import { setImmediate } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteBot } from '@shared/bots'
import { bindingDraft, remoteForSave, remoteView } from '../src/main/bots/config'
import {
  BotConnection,
  ConnectionRejected,
  type ConnectionContext
} from '../src/main/bots/connection'
import { RemoteListener, validateRemote } from '../src/main/bots/remote'
import { connectQQ } from '../src/main/bots/qqConnection'

const qq: RemoteBot = {
  mode: 'long',
  platform: 'qq',
  enabled: true,
  appId: '42',
  secret: 'client-secret',
  ownerId: 'owner-1'
}
const hello = { op: 10, d: { heartbeat_interval: 10000 } }
const ready = { op: 0, s: 1, t: 'READY', d: { session_id: 'session' } }

class MockSocket extends EventTarget {
  readyState = 1
  frames: unknown[] = []
  onmessage?: (event: { data: string }) => void
  send(raw: string) {
    this.frames.push(JSON.parse(raw))
  }
  push(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) })
  }
  close(code = 1000) {
    this.readyState = 3
    this.dispatchEvent(Object.assign(new Event('close'), { code }))
  }
}

function mockGateway() {
  const sockets: MockSocket[] = []
  const socket = vi.fn(() => {
    const ws = new MockSocket()
    sockets.push(ws)
    return ws as unknown as WebSocket
  })
  const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
    if (String(url).endsWith('getAppAccessToken'))
      return Response.json({ access_token: 'token', expires_in: '7200' })
    if (String(url).endsWith('/gateway'))
      return Response.json({ url: 'wss://api.sgroup.qq.com/websocket/' })
    return Response.json({ id: 'reply-1' })
  })
  return { sockets, fetch, socket }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('long connection settings', () => {
  const long: RemoteBot[] = [
    qq,
    { ...qq, platform: 'feishu', appId: 'cli_42' },
    { ...qq, platform: 'wecom', ownerId: 'my.name' },
    { ...qq, platform: 'telegram', appId: undefined, ownerId: '42', secret: '42:token' },
    { ...qq, platform: 'discord', appId: undefined, ownerId: '42', secret: 'discord-token-here' }
  ]
  it.each(long)(
    'allows $platform pairing before an owner exists only with its own app credentials',
    (bot) => {
      const saved = { port: 8789, bots: long }
      const input = { ...bot, secret: undefined, ownerId: 'ignore-this-id' }
      const draft = bindingDraft(input, saved)
      expect(draft).toMatchObject({ ...bot, ownerId: '' })
      const others = long.filter((item) => item.platform !== bot.platform)
      expect(() => bindingDraft(input, { ...saved, bots: others })).toThrow('BOT_INVALID')
      expect(() => bindingDraft(input, { ...saved, bots: [{ ...bot, mode: 'callback' }] })).toThrow(
        'BOT_INVALID'
      )
      expect(() => bindingDraft({ ...input, appId: '999' }, saved)).toThrow('BOT_SECRET_REQUIRED')
      expect(() => bindingDraft({ ...bot, mode: 'callback' }, saved)).toThrow('BOT_INVALID')
      expect(() => bindingDraft({ ...bot, secret: 'bad key' }, saved)).toThrow('BOT_INVALID')
      expect(() => bindingDraft({ ...bot, notify: true, events: [] }, saved)).toThrow('BOT_INVALID')
    }
  )
  it('rejects a webhook or malformed app before starting a native connection', () => {
    const saved = { port: 8789, bots: [] }
    expect(() => bindingDraft({ ...qq, platform: 'webhook' }, saved)).toThrow('BOT_INVALID')
    expect(() => bindingDraft({ ...qq, appId: 'abc' }, saved)).toThrow('BOT_INVALID')
    expect(() => bindingDraft({ ...qq, appId: undefined }, saved)).toThrow('BOT_INVALID')
    for (const platform of ['telegram', 'discord'] as const) {
      expect(() => bindingDraft({ ...qq, platform, appId: undefined }, saved)).toThrow(
        'BOT_INVALID'
      )
    }
  })
  it('accepts the five native transports and only exposes their public fields', () => {
    const config = { port: 8789, bots: long }
    validateRemote(config)
    const views = long.map(remoteView)
    expect(
      views.every((v) => v.mode === 'long' && v.hasSecret && !v.hasToken && !v.hasAesKey)
    ).toBe(true)
    for (const bot of long) expect(JSON.stringify(views)).not.toContain(bot.secret)
    expect(remoteForSave({ port: 8789, bots: views }, config).bots).toMatchObject(long)
  })
  it.each([
    { ...qq, platform: 'webhook' },
    { ...qq, platform: 'telegram' },
    { ...qq, platform: 'discord' },
    { ...qq, appId: 'not-digits' },
    { ...qq, token: 'callback-only' },
    { ...qq, ownerId: '' },
    { ...qq, mode: 'other' },
    { ...qq, mode: null }
  ])('rejects invalid identities, modes or credentials', (bot) => {
    expect(() => validateRemote({ port: 8789, bots: [bot as RemoteBot] })).toThrow('BOT_INVALID')
  })
  it('retains old callback settings but never reuses a secret when switching transports', () => {
    const old = { port: 8789, bots: [{ ...qq, mode: undefined }] }
    const request = { port: 8789, bots: [{ ...qq, secret: undefined }] }
    expect(() => remoteForSave(request, old)).toThrow('BOT_INVALID')
    expect(() =>
      remoteForSave(
        { ...request, bots: [{ ...qq, ownerId: 'new', secret: undefined }] },
        { port: 8789, bots: [qq] }
      )
    ).toThrow('BOT_SECRET_REQUIRED')
    expect(
      remoteForSave({ port: 8789, bots: [{ ...qq, mode: 'callback', secret: undefined }] }, old)
        .bots[0].secret
    ).toBe(qq.secret)
  })
  it('clears hidden inbound credentials on an identity change in notification-only mode', () => {
    const original: RemoteBot = {
      ...qq,
      platform: 'feishu',
      mode: 'callback',
      token: 'verify',
      aesKey: 'encrypt'
    }
    const stored = { port: 8789, bots: [original] }
    const next = remoteForSave(
      {
        port: 8789,
        bots: [
          {
            ...remoteView(original),
            enabled: false,
            notify: true,
            appId: 'cli_other',
            secret: 'other-key'
          }
        ]
      },
      stored
    )
    expect(next.bots[0]).toMatchObject({ enabled: false, notify: true, token: '', aesKey: '' })
    expect(() => validateRemote({ ...next, bots: [{ ...next.bots[0], enabled: true }] })).toThrow(
      'BOT_INVALID'
    )
    const telegram: RemoteBot = { ...long[3], mode: 'callback', token: 'a'.repeat(32) }
    const changed = remoteForSave(
      {
        port: 8789,
        bots: [{ ...remoteView(telegram), enabled: false, notify: true, secret: '456:new-token' }]
      },
      { port: 8789, bots: [telegram] }
    )
    expect(changed.bots[0].token).toBe('')
  })
  it.each([
    { notify: 1 },
    { notify: true, events: [] },
    { notify: true, events: ['unknown'] },
    { notify: true, events: ['completed', 'completed'] },
    { includePreview: 'true' },
    { outbound: {} }
  ])('validates notification switches, filters and destinations', (config) => {
    expect(() => validateRemote({ port: 8789, bots: [{ ...qq, ...config } as RemoteBot] })).toThrow(
      'BOT_INVALID'
    )
  })
})

describe('QQ gateway and common connection lifecycle', () => {
  it('preserves order, deduplicates commands, filters stale/foreign/group messages and replies privately', async () => {
    const { sockets, socket, fetch } = mockGateway()
    const dispatch = vi.fn(async () => 'desktop answer')
    const persist = vi.fn()
    const receipt = vi.fn()
    const record = vi.fn(() => receipt)
    const listener = new RemoteListener(dispatch, persist, fetch, record, socket)
    const config = { port: 8789, bots: [{ ...qq }] }
    try {
      await listener.configure(config, () => {})
      await setImmediate()
      expect(listener.listening).toBe(false)
      expect(listener.status('qq')).toBe('connecting')
      const ws = sockets[0]
      ws.push(hello)
      expect(ws.frames[0]).toEqual({
        op: 2,
        d: { token: 'QQBot token', intents: 1 << 25, shard: [0, 1] }
      })
      const data = {
        id: 'm',
        content: '/use id',
        author: { user_openid: qq.ownerId },
        timestamp: new Date().toISOString()
      }
      const event = { op: 0, t: 'C2C_MESSAGE_CREATE', s: 2, d: data }
      ws.push(event)
      ws.push(ready)
      expect(listener.status('qq')).toBe('connected')
      ws.push({ ...event, t: 'GROUP_AT_MESSAGE_CREATE' })
      ws.push({ ...event, d: { ...data, author: { user_openid: 'other' } } })
      ws.push({ ...event, d: { ...data, timestamp: '2000-01-01T00:00:00Z' } })
      ws.push({ ...event, d: { ...data, message_type: 1 } })
      await setImmediate()
      expect(dispatch).not.toHaveBeenCalled()
      ws.push(event)
      ws.push(event)
      ws.push({ ...event, s: 3, d: { ...data, id: 'm2', content: '/status' } })
      await setImmediate()
      expect(dispatch.mock.calls).toEqual([
        [expect.stringMatching(/\/qq$/), '/use id'],
        [expect.stringMatching(/\/qq$/), '/status']
      ])
      expect(receipt).toHaveBeenCalledTimes(2)
      expect(persist).toHaveBeenCalledTimes(2)
      expect(record).toHaveBeenCalledTimes(4)
      expect(fetch).toHaveBeenCalledTimes(4)
      const [address, init] = fetch.mock.calls[2]
      expect(address).toBe('https://api.bot.qq.com/v2/users/owner-1/messages')
      expect(init?.headers).toMatchObject({ Authorization: 'QQBot token' })
      expect(JSON.parse(String(init?.body))).toMatchObject({
        content: 'desktop answer',
        msg_id: 'm'
      })
      await listener.configure(structuredClone(config), () => {})
      expect(socket).toHaveBeenCalledOnce()
      await expect(
        listener.configure({ ...config, bots: [] }, () => {
          throw new Error('save failed')
        })
      ).rejects.toThrow('save failed')
      expect(ws.readyState).toBe(1)
      await listener.configure({ ...config, bots: [] }, () => {})
      expect(ws.readyState).toBe(3)
      expect(listener.status('qq')).toBeUndefined()
    } finally {
      listener.close()
    }
  })
  it('resumes after a lost heartbeat, stops on a permanent failure, and retries after saving', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    const { sockets, socket, fetch } = mockGateway()
    const listener = new RemoteListener(vi.fn(), vi.fn(), fetch, undefined, socket)
    const config = { port: 8789, bots: [{ ...qq }] }
    try {
      await listener.configure(config, () => {})
      await setImmediate()
      sockets[0].push(hello)
      sockets[0].push(ready)
      await vi.advanceTimersByTimeAsync(10000)
      expect(sockets[0].frames[1]).toEqual({ op: 1, d: 1 })
      await vi.advanceTimersByTimeAsync(10000)
      expect(listener.status('qq')).toBe('retrying')
      await vi.advanceTimersByTimeAsync(2100)
      sockets[1].push(hello)
      expect(sockets[1].frames[0]).toEqual({
        op: 6,
        d: { session_id: 'session', token: 'QQBot token', seq: 1 }
      })
      sockets[1].close(4915)
      await vi.advanceTimersByTimeAsync(70000)
      expect(listener.status('qq')).toBe('error')
      expect(socket).toHaveBeenCalledTimes(2)
      await listener.configure(structuredClone(config), () => {})
      await setImmediate()
      expect(socket).toHaveBeenCalledTimes(3)
    } finally {
      listener.close()
    }
    expect(vi.getTimerCount()).toBe(0)
  })
  it('does not open an untrusted gateway or retry rejected credentials', async () => {
    const { socket, fetch } = mockGateway()
    const ctx: ConnectionContext = {
      socket,
      fetch,
      signal: new AbortController().signal,
      ready: vi.fn(),
      receive: vi.fn()
    }
    fetch
      .mockResolvedValueOnce(Response.json({ access_token: 'token' }))
      .mockResolvedValueOnce(Response.json({ url: 'wss://api.sgroup.qq.com.other.org/' }))
    await expect(connectQQ(qq, ctx)).rejects.toThrow('Invalid QQ gateway')
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(connectQQ(qq, ctx)).rejects.toBeInstanceOf(ConnectionRejected)
    expect(socket).not.toHaveBeenCalled()
  })
  it('invalidates an in-flight DM check when its binding is cancelled, replaced or disconnected', async () => {
    const contexts: ConnectionContext[] = []
    const connection = new BotConnection(
      qq,
      async (_, ctx) => {
        contexts.push(ctx)
        await new Promise<void>((done) => ctx.signal.addEventListener('abort', () => done()))
      },
      { socket: vi.fn(), fetch: vi.fn(), receive: vi.fn() }
    )
    const ctx = contexts[0]!
    const event = { platform: qq.platform, ownerId: 'new', message: 'proof', createdAt: Date.now() }
    const first = vi.fn()
    const cancel = connection.observeBinding(first)
    expect(ctx.onBind).toBeUndefined()
    ctx.ready()
    const delayed = ctx.onBind!
    cancel()
    expect(ctx.onBind).toBeUndefined()
    const second = vi.fn()
    connection.observeBinding(second)
    cancel()
    delayed(event)
    expect(first).not.toHaveBeenCalled()
    expect(second).not.toHaveBeenCalled()
    const current = ctx.onBind!
    current(event)
    connection.stop()
    current(event)
    expect(second).toHaveBeenCalledOnce()
    expect(ctx.onBind).toBeUndefined()
  })

  it('cancels stalled authentication, ignores late events and stops all reconnect timers', async () => {
    vi.useFakeTimers()
    const actions: ConnectionContext[] = []
    const receive = vi.fn()
    const connection = new BotConnection(
      qq,
      async (_, ctx) => {
        actions.push(ctx)
        await new Promise<void>((done) => ctx.signal.addEventListener('abort', () => done()))
      },
      { socket: vi.fn(), fetch: vi.fn(), receive }
    )
    await vi.advanceTimersByTimeAsync(62000)
    expect(actions).toHaveLength(2)
    actions[0].ready()
    await actions[0].receive({ handshake: {} })
    expect(receive).not.toHaveBeenCalled()
    expect(connection.status).toBe('connecting')
    connection.stop()
    await vi.advanceTimersByTimeAsync(120000)
    expect(actions).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})
