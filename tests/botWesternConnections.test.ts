import { setImmediate } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import { ConnectionRejected, type ConnectionContext } from '../src/main/bots/connection'
import {
  connectDiscord,
  connectTelegram,
  resumeTelegramPolling,
  sendWesternNotification
} from '../src/main/bots/westernConnections'

class Gateway extends EventTarget {
  readyState = 1
  onmessage?: (e: { data: string }) => void
  sent: unknown[] = []
  send(text: string) {
    this.sent.push(JSON.parse(text))
  }
  push(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  close(code = 1000) {
    this.readyState = 3
    this.dispatchEvent(Object.assign(new Event('close'), { code }))
  }
}

function context() {
  const control = new AbortController()
  const gateway = new Gateway()
  const ctx = {
    signal: control.signal,
    onBind: undefined as ConnectionContext['onBind'],
    receive: vi.fn<ConnectionContext['receive']>(async (action) => {
      if (!('handshake' in action)) await action.reply('reply')
    }),
    ready: vi.fn<ConnectionContext['ready']>(),
    fetch: vi.fn<typeof fetch>(),
    socket: vi.fn(() => gateway as unknown as WebSocket)
  }
  return { ctx, gateway, control }
}
const telegram: RemoteBot = {
  enabled: true,
  mode: 'long',
  ownerId: '42',
  platform: 'telegram',
  secret: '42:bot-token'
}
const discord: RemoteBot = { ...telegram, platform: 'discord', secret: 'private-token-1234' }
const proof = BOT_BIND_PREFIX + ' 0123456789AB'
const hello = { op: 10, d: { heartbeat_interval: 10000 } }
const ready = {
  op: 0,
  s: 1,
  t: 'READY',
  d: { session_id: 'session', resume_gateway_url: 'wss://gateway-us-east1-b.discord.gg' }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Telegram long polling', () => {
  it('pairs only a fresh DM and resumes after the proof without replaying the batch', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const { ctx, control } = context()
    const base = {
      from: { id: 12345678901, is_bot: false },
      chat: { id: 12345678901, type: 'private' },
      date: Math.floor(Date.now() / 1000),
      text: proof
    }
    const result = [
      { text: '/list' },
      { text: proof.slice(0, -1) },
      { date: base.date - 1 },
      { from: { ...base.from, is_bot: true } },
      { chat: { ...base.chat, type: 'group' } },
      { chat: { ...base.chat, id: 42 } },
      { forward_origin: {} },
      { via_bot: {} },
      { sender_chat: {} },
      { sender_business_bot: {} },
      { business_connection_id: 'other' },
      { reply_to_message: {} },
      { external_reply: {} },
      { quote: {} },
      { edit_date: base.date },
      {}
    ].map((patch, index) => ({ update_id: 10 + index, message: { ...base, ...patch } }))
    const offset = 10 + result.length
    ctx.fetch.mockResolvedValueOnce(Response.json({ ok: true, result }))
    ctx.onBind = vi.fn(() => control.abort())
    await connectTelegram({ ...telegram, ownerId: '', enabled: false }, ctx)
    expect(ctx.onBind).toHaveBeenCalledExactlyOnceWith({
      platform: 'telegram',
      ownerId: '12345678901',
      message: proof,
      createdAt: base.date * 1000,
      telegramOffset: offset
    })
    expect(ctx.receive).not.toHaveBeenCalled()
    expect(ctx.fetch).toHaveBeenCalledOnce()

    const next = context()
    const bot = { ...telegram, ownerId: String(base.from.id) }
    resumeTelegramPolling(bot, offset)
    next.ctx.fetch.mockResolvedValueOnce(
      Response.json({
        ok: true,
        result: [
          ...result,
          { update_id: offset, message: base },
          { update_id: offset + 1, message: { ...base, text: proof.slice(0, -1) } },
          { update_id: offset + 2, message: { ...base, text: '/status' } }
        ]
      })
    )
    next.ctx.receive.mockImplementationOnce(async () => next.control.abort())
    await connectTelegram(bot, next.ctx)
    expect(JSON.parse(String(next.ctx.fetch.mock.calls[0][1]?.body)).offset).toBe(offset)
    expect(next.ctx.receive).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ text: '/status' })
    )
  })

  it('filters the backlog and non-owner updates, replies and advances the cursor until aborted', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const { ctx, control } = context()
    const base = {
      from: { id: 42, is_bot: false },
      chat: { id: 42, type: 'private' },
      date: Math.floor(Date.now() / 1000),
      text: '/list'
    }
    const result = [
      { date: base.date - 30 },
      { chat: { id: 42, type: 'group' } },
      { from: { id: 99, is_bot: false } },
      { forward_origin: {} },
      { text: '/status' }
    ].map((patch, index) => ({ update_id: 10 + index, message: { ...base, ...patch } }))
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ ok: true, result }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init!.signal!.addEventListener('abort', () => reject(new Error(telegram.secret)), {
              once: true
            })
          })
      )
    const run = connectTelegram({ ...telegram }, ctx)
    await setImmediate()
    expect(ctx.ready).toHaveBeenCalledOnce()
    expect(ctx.receive).toHaveBeenCalledOnce()
    expect(ctx.receive.mock.calls[0][0]).toMatchObject({ id: '14', text: '/status' })
    expect(ctx.fetch.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual([
      'getUpdates',
      'sendMessage',
      'getUpdates'
    ])
    const [, reply, poll] = ctx.fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
    expect(reply).toMatchObject({ chat_id: '42', text: 'reply' })
    expect(poll).toEqual({ offset: 15, timeout: 25, allowed_updates: ['message'] })
    const notify = ctx.ready.mock.calls[0][0]!
    ctx.fetch.mockResolvedValueOnce(Response.json({ ok: true }))
    await notify('notice')
    expect(JSON.parse(String(ctx.fetch.mock.calls[3][1]?.body))).toMatchObject({
      chat_id: '42',
      text: 'notice'
    })
    control.abort()
    await run
    expect(ctx.fetch.mock.calls[2][1]?.signal?.aborted).toBe(true)
    await expect(notify('after disconnect')).rejects.toThrow('BOT_DELIVERY_FAILED')
    expect(ctx.fetch).toHaveBeenCalledTimes(4)
  })

  it.each([401, 409])('stops on HTTP %i without deleting an existing webhook', async (status) => {
    const { ctx } = context()
    ctx.fetch.mockResolvedValueOnce(new Response(telegram.secret, { status }))
    await expect(connectTelegram({ ...telegram }, ctx)).rejects.toBeInstanceOf(ConnectionRejected)
    expect(ctx.ready).not.toHaveBeenCalled()
    expect(ctx.fetch).toHaveBeenCalledOnce()
    expect(ctx.fetch.mock.calls[0][0]).toMatch(/\/getUpdates$/)
  })

  it('omits the request URL from recoverable failures', async () => {
    const { ctx } = context()
    ctx.fetch.mockRejectedValueOnce(new Error(telegram.secret))
    await expect(connectTelegram({ ...telegram }, ctx)).rejects.toThrow(/^Polling failed$/)
  })
})

describe('Discord Gateway', () => {
  it.each([true, false])(
    'pairs only a verified DM while listening (existing owner %s)',
    async (existing) => {
      const { ctx, gateway, control } = context()
      const bot = { ...discord, enabled: existing, ownerId: existing ? discord.ownerId : '' }
      const run = connectDiscord(bot, ctx)
      gateway.push(hello)
      gateway.push(ready)
      const data = {
        type: 0,
        channel_id: '10',
        content: proof,
        author: { id: '1234567890123456789' },
        timestamp: new Date().toISOString()
      }
      let s = 1
      function push(patch: object) {
        gateway.push({
          op: 0,
          t: 'MESSAGE_CREATE',
          s: ++s,
          d: { id: String(100 + s), ...data, ...patch }
        })
      }
      push({ author: { id: discord.ownerId } })
      await setImmediate()
      expect(ctx.fetch).not.toHaveBeenCalled()
      expect(ctx.receive).not.toHaveBeenCalled()

      // The user can start pairing on an already connected gateway.
      const accept = vi.fn()
      ctx.onBind = accept
      ctx.fetch
        .mockResolvedValueOnce(Response.json({ type: 3, id: '9' }))
        .mockResolvedValueOnce(Response.json({ type: 1, id: '10', recipients: [{ id: '7' }] }))
        .mockResolvedValueOnce(Response.json({ type: 1, id: '10', recipients: [data.author] }))
      for (const patch of [
        { content: '/status' },
        { content: proof.slice(0, -1), author: { id: discord.ownerId } },
        { guild_id: '5' },
        { author: { ...data.author, bot: true } },
        { author: { ...data.author, system: true } },
        { author: { id: 'abc' } },
        { webhook_id: '6' },
        { edited_timestamp: data.timestamp },
        { message_reference: {} },
        { message_snapshots: [{}] },
        { timestamp: '2020-01-01T00:00:00Z' },
        { channel_id: '9' },
        {},
        {}
      ])
        push(patch)
      await setImmediate()
      expect(accept).toHaveBeenCalledExactlyOnceWith({
        platform: 'discord',
        ownerId: data.author.id,
        message: proof,
        createdAt: Date.parse(data.timestamp)
      })
      expect(ctx.receive).not.toHaveBeenCalled()
      expect(ctx.fetch.mock.calls.map(([url]) => url)).toEqual(
        ['9', '10', '10'].map((id) => 'https://discord.com/api/v10/channels/' + id)
      )
      if (existing) {
        ctx.fetch
          .mockResolvedValueOnce(
            Response.json({ type: 1, id: '11', recipients: [{ id: bot.ownerId }] })
          )
          .mockResolvedValueOnce(Response.json({ id: '1001' }))
        await ctx.ready.mock.calls[0][0]!('notice')
        expect(ctx.fetch.mock.calls.at(-1)![0]).toBe(
          'https://discord.com/api/v10/channels/11/messages'
        )
      }
      // Simulate cancellation during channel verification.
      ctx.fetch.mockImplementationOnce(async () => {
        ctx.onBind = undefined
        return Response.json({ type: 1, id: '10', recipients: [data.author] })
      })
      push({})
      await setImmediate()
      expect(ctx.onBind).toBeUndefined()
      expect(accept).toHaveBeenCalledOnce()
      control.abort()
      await run
    }
  )

  it('uses only the DM intent and only responds to new private text from the owner', async () => {
    const { ctx, gateway, control } = context()
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ type: 3, id: '9' }))
      .mockResolvedValueOnce(Response.json({ type: 1, id: '10' }))
      .mockResolvedValueOnce(Response.json({ id: '1000' }))
    const run = connectDiscord({ ...discord }, ctx)
    gateway.push(hello)
    expect(gateway.sent[0]).toMatchObject({ op: 2, d: { intents: 4096, token: discord.secret } })
    expect(ctx.ready).not.toHaveBeenCalled()
    gateway.push(ready)
    expect(ctx.ready).toHaveBeenCalledOnce()
    const data = {
      type: 0,
      channel_id: '10',
      content: '/status',
      author: { id: '42' },
      timestamp: new Date().toISOString()
    }
    const cases = [
      { guild_id: '5' },
      { author: { id: '7' } },
      { author: { id: '42', bot: true } },
      { message_reference: {} },
      { timestamp: '2020-01-01T00:00:00Z' },
      { channel_id: '9' },
      {}
    ]
    cases.forEach((patch, i) =>
      gateway.push({
        op: 0,
        t: 'MESSAGE_CREATE',
        s: 2 + i,
        d: { id: String(100 + i), ...data, ...patch }
      })
    )
    await setImmediate()
    expect(ctx.receive).toHaveBeenCalledOnce()
    expect(ctx.receive.mock.calls[0][0]).toMatchObject({ id: '106', text: '/status' })
    const [url, init] = ctx.fetch.mock.calls[2]
    expect(url).toBe('https://discord.com/api/v10/channels/10/messages')
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bot ' + discord.secret }
    })
    expect(JSON.parse(String(init?.body))).toMatchObject({
      content: 'reply',
      allowed_mentions: { parse: [] }
    })
    const notify = ctx.ready.mock.calls[0][0]!
    ctx.fetch.mockResolvedValueOnce(Response.json({ id: '1001' }))
    await notify('notice')
    expect(ctx.fetch.mock.calls[3][0]).toBe(url)
    await expect(notify('cancelled', AbortSignal.abort())).rejects.toThrow('BOT_DELIVERY_FAILED')
    expect(ctx.fetch).toHaveBeenCalledTimes(4)
    gateway.push({ op: 1 })
    expect(gateway.sent.at(-1)).toEqual({ op: 1, d: 8 })
    control.abort()
    await run
    expect(gateway.readyState).toBe(3)
    expect(gateway.onmessage).toBeNull()
  })

  it('heartbeats with jitter and stops when a heartbeat goes unanswered', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const { ctx, gateway } = context()
    const run = connectDiscord({ ...discord }, ctx)
    gateway.push(hello)
    gateway.push(ready)
    vi.advanceTimersByTime(5000)
    expect(gateway.sent.at(-1)).toEqual({ op: 1, d: 1 })
    gateway.push({ op: 11 })
    vi.advanceTimersByTime(10000)
    expect(gateway.readyState).toBe(1)
    vi.advanceTimersByTime(10000)
    await run
    expect(gateway.readyState).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['wss://gateway-us-east1-b.discord.gg', 'wss://gateway-us-east1-b.discord.gg'],
    ['wss://gateway.discord.gg.evil.invalid/', 'wss://gateway.discord.gg']
  ])('resumes only at an official gateway after %s', async (target, expected) => {
    const bot = { ...discord }
    const first = context()
    const run = connectDiscord(bot, first.ctx)
    first.gateway.push(hello)
    first.gateway.push({ ...ready, d: { ...ready.d, resume_gateway_url: target } })
    first.gateway.push({ op: 7 })
    await run
    const next = context()
    const reconnect = connectDiscord(bot, next.ctx)
    expect(next.ctx.socket).toHaveBeenCalledWith(expected + '/?v=10&encoding=json')
    next.gateway.push(hello)
    expect(next.gateway.sent[0]).toEqual({
      op: 6,
      d: { token: bot.secret, session_id: 'session', seq: 1 }
    })
    next.gateway.push({ op: 9, d: false })
    await reconnect
    const fresh = context()
    const identify = connectDiscord(bot, fresh.ctx)
    fresh.gateway.push(hello)
    expect(fresh.gateway.sent[0]).toMatchObject({ op: 2 })
    fresh.gateway.close(4004)
    await expect(identify).rejects.toBeInstanceOf(ConnectionRejected)
  })

  it('never propagates socket errors containing credentials', async () => {
    const { ctx } = context()
    ctx.socket.mockImplementation(() => {
      throw new Error(discord.secret)
    })
    await expect(connectDiscord({ ...discord }, ctx)).rejects.toThrow(/^Gateway failed$/)
  })
})

describe('Notifications to the bound owner', () => {
  it.each(['callback', 'long'] as const)(
    'sends to a Telegram user in %s mode without enabling incoming commands',
    async (mode) => {
      const { ctx } = context()
      ctx.fetch.mockResolvedValueOnce(Response.json({ ok: true }))
      await sendWesternNotification({ ...telegram, enabled: false, mode }, ctx, 'job finished')
      expect(ctx.fetch).toHaveBeenCalledOnce()
      const [url, init] = ctx.fetch.mock.calls[0]
      expect(url).toBe('https://api.telegram.org/bot' + telegram.secret + '/sendMessage')
      expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
      expect(JSON.parse(String(init?.body))).toEqual({
        chat_id: telegram.ownerId,
        text: 'job finished',
        protect_content: true,
        link_preview_options: { is_disabled: true }
      })
      expect(ctx.socket).not.toHaveBeenCalled()
      expect(ctx.receive).not.toHaveBeenCalled()
    }
  )

  it('creates and reuses a single Discord DM without needing a gateway connection', async () => {
    const { ctx } = context()
    const bot = { ...discord, enabled: false }
    ctx.fetch
      .mockResolvedValueOnce(
        Response.json({ id: '123', type: 1, recipients: [{ id: bot.ownerId }] })
      )
      .mockResolvedValueOnce(Response.json({ id: '50', channel_id: '123' }))
      .mockResolvedValueOnce(Response.json({ id: '51', channel_id: '123' }))
    await sendWesternNotification(bot, ctx, '@everyone')
    await sendWesternNotification(bot, ctx, 'next')
    expect(ctx.fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://discord.com/api/v10/users/@me/channels',
      'https://discord.com/api/v10/channels/123/messages',
      'https://discord.com/api/v10/channels/123/messages'
    ])
    for (const [, init] of ctx.fetch.mock.calls) {
      expect(init).toMatchObject({
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bot ' + discord.secret }
      })
      expect(init?.body).not.toContain(discord.secret)
    }
    expect(JSON.parse(String(ctx.fetch.mock.calls[0][1]?.body))).toEqual({
      recipient_id: bot.ownerId
    })
    expect(JSON.parse(String(ctx.fetch.mock.calls[1][1]?.body))).toMatchObject({
      content: '@everyone',
      allowed_mentions: { parse: [] }
    })
    expect(ctx.socket).not.toHaveBeenCalled()
    expect(ctx.receive).not.toHaveBeenCalled()
  })

  it.each([
    { type: 3, recipients: [{ id: '42' }] },
    { type: 1, recipients: [{ id: '77' }] },
    { type: 1, recipients: [{ id: '42' }, { id: '77' }] },
    { type: 1 },
    { type: 1, recipients: [{ id: '42', bot: true }] }
  ])('does not send content to unverified Discord destinations %o', async (channel) => {
    const { ctx } = context()
    ctx.fetch.mockResolvedValueOnce(Response.json({ id: '123', ...channel }))
    await expect(sendWesternNotification({ ...discord }, ctx, 'private')).rejects.toThrow(
      /^BOT_DELIVERY_FAILED$/
    )
    expect(ctx.fetch).toHaveBeenCalledOnce()
    expect(ctx.fetch.mock.calls[0][1]?.body).not.toContain('private')
  })

  it('rejects public keys, group addresses, permission failures and provider errors without leaking credentials', async () => {
    const { ctx } = context()
    const fail = async (bot: RemoteBot) => {
      await expect(sendWesternNotification(bot, ctx, 'notice')).rejects.toThrow(
        /^BOT_DELIVERY_FAILED$/
      )
    }
    await fail({ ...discord, mode: 'callback', secret: 'a'.repeat(64) })
    await fail({ ...telegram, ownerId: '-1000' })
    await fail({ ...telegram, ownerId: '@channel' })
    expect(ctx.fetch).not.toHaveBeenCalled()
    ctx.fetch
      .mockResolvedValueOnce(new Response(discord.secret, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ ok: false, description: telegram.secret }))
      .mockRejectedValueOnce(new Error(telegram.secret))
    await fail({ ...discord })
    await fail({ ...telegram })
    await fail({ ...telegram })
    expect(ctx.fetch).toHaveBeenCalledTimes(3)
  })
})
