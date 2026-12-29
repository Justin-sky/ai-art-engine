import protobuf from 'protobufjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteBot } from '../src/shared/bots'
import type { BotCallback } from '../src/main/bots/callback'
import {
  BotConnection,
  ConnectionRateLimited,
  ConnectionRejected
} from '../src/main/bots/connection'
import { connectFeishu, connectWecom } from '../src/main/bots/chinaConnections'
import { connectQQ } from '../src/main/bots/qqConnection'

class FakeSocket extends EventTarget {
  readyState = 0
  onopen?: () => void
  onmessage?: (data: { data: unknown }) => void
  send = vi.fn((_data: string | Uint8Array) => {})
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  push(data: unknown) {
    this.onmessage?.({ data })
  }
  close() {
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }
  json() {
    return JSON.parse(this.send.mock.calls.at(-1)![0] as string)
  }
  ack(errcode = 0) {
    this.push(JSON.stringify({ headers: this.json().headers, errcode }))
  }
}

const feishu: RemoteBot = {
  platform: 'feishu',
  enabled: true,
  mode: 'long',
  appId: 'cli_1',
  ownerId: 'ou_user',
  secret: 'private-app-key'
}
const wecom: RemoteBot = {
  platform: 'wecom',
  enabled: true,
  mode: 'long',
  appId: 'bot123',
  ownerId: 'owner',
  secret: 'private-bot-key'
}
const wsUrl = 'wss://msg-frontier.feishu.cn/ws/v2?service_id=789&device_id=abc'
function harness() {
  const controller = new AbortController()
  const socket = new FakeSocket()
  const ctx = {
    socket: vi.fn((_url: string) => socket as unknown as WebSocket),
    ready: vi.fn(),
    fetch: vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        code: 0,
        data: { URL: wsUrl, ClientConfig: { PingInterval: 30 } }
      })
    ),
    signal: controller.signal,
    receive: vi.fn(async (_action: BotCallback) => {})
  }
  function action() {
    const value = ctx.receive.mock.calls.at(-1)![0]
    if ('handshake' in value) throw new Error()
    return value
  }
  return { ctx, socket, controller, action }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

// Use an independent schema to check wire numbers, nested headers and 64-bit IDs.
const wire = protobuf
  .parse(
    [
      'syntax="proto2";',
      'message Head { required string key = 1; required string value = 2; }',
      'message Packet { required uint64 seq = 1; required uint64 log = 2;',
      'required int32 service = 3; required int32 method = 4;',
      'repeated Head headers = 5; optional bytes payload = 8; optional string trace = 9; }'
    ].join('\n')
  )
  .root.lookupType('Packet')
function packet(payload: Buffer, attrs: Record<string, string> = {}) {
  const headers = { type: 'event', message_id: 'msg', sum: '1', seq: '0', ...attrs }
  const bytes = wire
    .encode({
      service: 789,
      seq: '18446744073709551614',
      log: 65,
      trace: 'trace',
      method: headers.type === 'pong' ? 0 : 1,
      headers: Object.entries(headers).map(([key, value]) => ({ key, value })),
      payload
    })
    .finish()
  return Uint8Array.from(bytes).buffer
}
function lastPacket(socket: FakeSocket) {
  const msg = wire.decode(socket.send.mock.calls.at(-1)![0] as Uint8Array)
  return wire.toObject(msg, { longs: String })
}
function event(changes = {}) {
  return Buffer.from(
    JSON.stringify({
      schema: '2.0',
      header: {
        app_id: feishu.appId,
        event_type: 'im.message.receive_v1',
        create_time: String(Date.now())
      },
      event: {
        sender: { sender_type: 'user', sender_id: { open_id: feishu.ownerId } },
        message: {
          message_id: 'om_reference',
          chat_type: 'p2p',
          message_type: 'text',
          create_time: String(Date.now()),
          content: JSON.stringify({ text: '/list' }),
          ...changes
        }
      }
    })
  )
}

describe('Feishu event socket', () => {
  it('routes a fresh direct binding message separately from commands on an unbound connection', async () => {
    const { ctx, socket, controller } = harness()
    const onBind = vi.fn()
    const connected = connectFeishu({ ...feishu, ownerId: '', enabled: false }, { ...ctx, onBind })
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    socket.push(packet(event()))
    const text = '  绑定   aBcDeF123456  '
    const createdAt = Date.now() - 1234
    const content = JSON.stringify({ text })
    socket.push(packet(event({ create_time: String(createdAt), content })))
    expect(onBind).toHaveBeenCalledOnce()
    expect(onBind).toHaveBeenCalledWith({
      platform: feishu.platform,
      appId: feishu.appId,
      ownerId: feishu.ownerId,
      message: text,
      createdAt
    })
    socket.push(packet(event({ create_time: undefined, content })))
    expect(onBind).toHaveBeenLastCalledWith(expect.objectContaining({ createdAt: Date.now() }))
    socket.push(packet(event({ create_time: Math.floor(createdAt / 1000), content })))
    expect(onBind).toHaveBeenLastCalledWith(
      expect.objectContaining({ createdAt: Math.floor(createdAt / 1000) * 1000 })
    )
    expect(ctx.receive).not.toHaveBeenCalled()
    expect(ctx.fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(Buffer.from(lastPacket(socket).payload).toString())).toEqual({ code: 200 })
    controller.abort()
    await connected
  })

  it('excludes pairing codes from normal messages and checks source, age and chat context', async () => {
    const { ctx, socket, controller } = harness()
    const onBind = vi.fn()
    const connected = connectFeishu(feishu, { ...ctx, onBind })
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    const content = JSON.stringify({ text: '绑定 0123456789AB' })
    const candidate = event({ content }).toString()
    for (const changes of [
      { chat_type: 'group' },
      { message_type: 'merge_forward' },
      { parent_id: 'om_parent' },
      { root_id: 'om_root' },
      { upper_message_id: 'om_merged' },
      { thread_id: 'omt_thread' },
      { is_forwarded: true },
      { mentions: [{ id: 'ou_someone' }] },
      { create_time: Date.now() - 310000 },
      { create_time: null },
      { message_id: '' },
      { content: JSON.stringify({ text: '绑定 too-short' }) },
      { content: JSON.stringify({ text: '绑定 0123456789AB /list' }) }
    ])
      socket.push(packet(event({ content, ...changes })))
    for (const payload of [
      candidate.replace('cli_1', 'cli_wrong'),
      candidate.replace('im.message.receive_v1', 'other'),
      candidate.replace('"user"', '"bot"'),
      candidate.replace('ou_user', 'other'),
      candidate.replace('ou_user', 'ou_'),
      candidate.replace('ou_user', 'ou_ a'),
      candidate.replace(String(Date.now()), '1500000000000')
    ])
      socket.push(packet(Buffer.from(payload)))
    expect(onBind).not.toHaveBeenCalled()
    socket.push(packet(Buffer.from(candidate.replace('ou_user', 'ou_new'))))
    expect(onBind).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'ou_new' }))
    socket.push(packet(Buffer.from(event().toString().replace('ou_user', 'ou_new'))))
    expect(ctx.receive).not.toHaveBeenCalled()
    socket.push(packet(event()))
    expect(ctx.receive).toHaveBeenCalledOnce()
    controller.abort()
    await connected
  })

  it('ignores repeated pairing messages from the owner when no pairing is active', async () => {
    const { ctx, socket, controller } = harness()
    const connected = connectFeishu(feishu, ctx)
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    const replay = packet(event({ content: JSON.stringify({ text: '绑定 0123456789AB' }) }))
    socket.push(replay)
    socket.push(replay)
    expect(ctx.receive).not.toHaveBeenCalled()
    expect(ctx.fetch).toHaveBeenCalledOnce()
    const command = '/send 请说明这里的绑定设置'
    socket.push(packet(event({ content: JSON.stringify({ text: command }) })))
    expect(ctx.receive).toHaveBeenCalledWith(expect.objectContaining({ text: command }))
    controller.abort()
    await connected
  })

  it('sends proactive messages and honors both request and session cancellation', async () => {
    const { ctx, socket, controller } = harness()
    const connection = new BotConnection(feishu, connectFeishu, ctx)
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ code: 0, tenant_access_token: 'temporary' }))
      .mockResolvedValueOnce(Response.json({ code: 0 }))
    await connection.notify('done', controller.signal)
    expect(JSON.parse(String(ctx.fetch.mock.calls[2][1]?.body))).toMatchObject({
      receive_id: feishu.ownerId,
      content: JSON.stringify({ text: 'done' })
    })
    controller.abort()
    expect(ctx.fetch.mock.calls[2][1]?.signal?.aborted).toBe(true)
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ code: 0, tenant_access_token: 'temporary' }))
      .mockResolvedValueOnce(Response.json({ code: 0 }))
    await connection.notify('done', new AbortController().signal)
    connection.stop()
    expect(ctx.fetch.mock.calls[4][1]?.signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('discovers the gateway, responds to control settings, assembles split packets and replies privately', async () => {
    const { ctx, socket, controller, action } = harness()
    const connected = connectFeishu(feishu, ctx)
    await vi.advanceTimersByTimeAsync(0)
    expect(ctx.fetch).toHaveBeenCalledWith(
      'https://open.feishu.cn/callback/ws/endpoint',
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        body: JSON.stringify({ AppID: feishu.appId, AppSecret: feishu.secret })
      })
    )
    expect(ctx.socket).toHaveBeenCalledWith(wsUrl)
    socket.open()
    expect(ctx.ready).toHaveBeenCalledOnce()
    expect(lastPacket(socket)).toMatchObject({
      service: 789,
      method: 0,
      headers: [{ key: 'type', value: 'ping' }]
    })
    socket.push(packet(Buffer.from('{"PingInterval":15}'), { type: 'pong' }))
    await vi.advanceTimersByTimeAsync(15000)
    expect(socket.send).toHaveBeenCalledTimes(2)
    const message = event()
    socket.push(packet(message.subarray(50), { sum: '2', seq: '1' }))
    expect(ctx.receive).not.toHaveBeenCalled()
    socket.push(packet(message.subarray(0, 50), { sum: '2' }))
    expect(action()).toMatchObject({ id: 'om_reference', text: '/list' })
    const ack = lastPacket(socket)
    expect(ack).toMatchObject({ seq: '18446744073709551614', log: '65', trace: 'trace', method: 1 })
    expect(JSON.parse(Buffer.from(ack.payload).toString())).toEqual({ code: 200 })
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ code: 0, tenant_access_token: 'temporary' }))
      .mockResolvedValueOnce(Response.json({ code: 0 }))
    await action().reply('done')
    expect(ctx.fetch).toHaveBeenLastCalledWith(
      'https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id',
      expect.objectContaining({
        body: JSON.stringify({
          receive_id: feishu.ownerId,
          msg_type: 'text',
          content: '{"text":"done"}'
        })
      })
    )
    controller.abort()
    await connected
    expect(socket.readyState).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
    await expect(action().reply('late')).rejects.toThrow()
    expect(ctx.fetch).toHaveBeenCalledTimes(3)
  })

  it('filters unrelated, malformed and stale messages, expiring partial frames before reuse', async () => {
    const { ctx, socket, controller } = harness()
    const connected = connectFeishu(feishu, ctx)
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    socket.push(Uint8Array.from([255, 0, 0]))
    for (const data of [
      event({ chat_type: 'group' }),
      event({ message_type: 'image' }),
      event({ create_time: Date.now() - 310000 }),
      event({ create_time: 'x' }),
      Buffer.from(event().toString().replace('ou_user', 'other')),
      Buffer.from(event().toString().replace('cli_1', 'other'))
    ])
      socket.push(packet(data))
    const data = event()
    socket.push(packet(data.subarray(0, 30), { sum: '2' }))
    await vi.advanceTimersByTimeAsync(6000)
    socket.push(packet(data.subarray(30), { sum: '2', seq: '1' }))
    expect(ctx.receive).not.toHaveBeenCalled()
    controller.abort()
    await connected
  })

  it('rejects invalid app credentials and refuses an unrelated gateway', async () => {
    const { ctx } = harness()
    ctx.fetch.mockResolvedValueOnce(Response.json({ code: 514, msg: feishu.secret }))
    await expect(connectFeishu(feishu, ctx)).rejects.toBeInstanceOf(ConnectionRejected)
    ctx.fetch.mockResolvedValueOnce(
      Response.json({ code: 0, data: { URL: 'wss://feishu.cn.example.org/?service_id=1' } })
    )
    await expect(connectFeishu(feishu, ctx)).rejects.toThrow('Bot endpoint unavailable')
    expect(ctx.socket).not.toHaveBeenCalled()
  })
  it('distinguishes rate limiting from rejected credentials without echoing upstream errors', async () => {
    const { ctx } = harness()
    ctx.fetch.mockResolvedValueOnce(new Response('private', { status: 429 }))
    await expect(connectFeishu(feishu, ctx)).rejects.toBeInstanceOf(ConnectionRateLimited)
    ctx.fetch.mockResolvedValueOnce(Response.json({ code: 1000040350, msg: 'private' }))
    await expect(connectFeishu(feishu, ctx)).rejects.toBeInstanceOf(ConnectionRateLimited)
    ctx.fetch.mockRejectedValueOnce(new Error('private'))
    await expect(connectFeishu(feishu, ctx)).rejects.toThrow(/^Bot endpoint unavailable$/)
  })
  it('releases a socket that stops answering heartbeats', async () => {
    const { ctx, socket } = harness()
    const connected = connectFeishu(feishu, ctx)
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    await vi.advanceTimersByTimeAsync(60000)
    expect(socket.readyState).toBe(3)
    await connected
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('QQ gateway session', () => {
  it.each([false, true])(
    'separates C2C pairing from owner commands (remote enabled: %s)',
    async (enabled) => {
      const { ctx, socket, controller } = harness()
      ctx.fetch
        .mockResolvedValueOnce(Response.json({ access_token: 'gateway', expires_in: 7200 }))
        .mockResolvedValueOnce(Response.json({ url: 'wss://api.sgroup.qq.com/websocket/' }))
      const bot: RemoteBot = {
        ...feishu,
        platform: 'qq',
        appId: '123456',
        enabled,
        ownerId: enabled ? 'old_user' : ''
      }
      const onBind = vi.fn()
      const connected = connectQQ(bot, { ...ctx, onBind })
      await vi.advanceTimersByTimeAsync(0)
      socket.open()
      socket.push(JSON.stringify({ op: 10, d: { heartbeat_interval: 30000 } }))
      const createdAt = Date.now() - 1000
      const message = '  绑定  012345ABCDEF  '
      const author = { user_openid: 'old_user' }
      let s = 0
      function push(changes = {}, t = 'C2C_MESSAGE_CREATE') {
        const d = {
          id: 'msg',
          content: message,
          author,
          timestamp: new Date(createdAt).toISOString(),
          ...changes
        }
        socket.push(JSON.stringify({ op: 0, t, s: ++s, d }))
      }
      push()
      socket.push(JSON.stringify({ op: 0, t: 'READY', s: ++s, d: { session_id: 'session' } }))
      push({}, 'GROUP_AT_MESSAGE_CREATE')
      for (const data of [
        { author: { ...author, bot: true } },
        { author: { user_openid: '../bad' } },
        { author: {} },
        { id: '' },
        { group_openid: 'group' },
        { message_type: 103 },
        { message_reference: { message_id: 'old' } },
        { message_scene: { ext: ['ref_msg_idx=REFIDX_xxx'] } },
        { is_forwarded: true },
        { attachments: [{}] },
        { timestamp: new Date(createdAt - 300000).toISOString() },
        { timestamp: 'invalid' },
        { content: '绑定 012345ABCDEF /list' },
        { content: '绑定 bad-code' },
        { content: '/status', author: { user_openid: 'new_user' } }
      ])
        push(data)
      expect(onBind).not.toHaveBeenCalled()
      expect(ctx.receive).not.toHaveBeenCalled()
      push({
        author: { user_openid: 'new_user' },
        message_type: 0,
        message_scene: { ext: ['msg_idx=REFIDX_xxx'] }
      })
      expect(onBind).toHaveBeenCalledOnce()
      expect(onBind).toHaveBeenCalledWith({
        platform: 'qq',
        appId: bot.appId,
        ownerId: 'new_user',
        message,
        createdAt
      })
      expect(ctx.receive).not.toHaveBeenCalled()
      push({ content: '/status' })
      expect(ctx.receive).toHaveBeenCalledTimes(enabled ? 1 : 0)
      expect(ctx.fetch).toHaveBeenCalledTimes(2)
      controller.abort()
      await connected
    }
  )

  it('uses the active token and sends only proactive fields to the owner', async () => {
    const { ctx, socket, controller } = harness()
    ctx.fetch
      .mockResolvedValueOnce(Response.json({ access_token: 'gateway', expires_in: 7200 }))
      .mockResolvedValueOnce(Response.json({ url: 'wss://api.sgroup.qq.com/websocket/' }))
      .mockResolvedValueOnce(Response.json({ id: 'sent' }))
    const bot: RemoteBot = { ...feishu, platform: 'qq', appId: '123456', ownerId: 'openid' }
    const connection = new BotConnection(bot, connectQQ, ctx)
    await vi.advanceTimersByTimeAsync(0)
    socket.open()
    socket.push(JSON.stringify({ op: 10, d: { heartbeat_interval: 30000 } }))
    socket.push(JSON.stringify({ op: 0, t: 'READY', s: 1, d: { session_id: 'session' } }))
    await connection.notify('task done', controller.signal)
    expect(ctx.fetch).toHaveBeenCalledTimes(3)
    expect(ctx.fetch).toHaveBeenLastCalledWith(
      'https://api.bot.qq.com/v2/users/openid/messages',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'QQBot gateway' }),
        body: JSON.stringify({ msg_type: 0, content: 'task done' })
      })
    )
    connection.stop()
    expect(ctx.fetch.mock.calls[2][1]?.signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})

function callback(changes = {}) {
  return JSON.stringify({
    cmd: 'aibot_msg_callback',
    headers: { req_id: 'reply-request' },
    body: {
      aibotid: wecom.appId,
      msgid: 'id123',
      chattype: 'single',
      msgtype: 'text',
      from: { userid: wecom.ownerId },
      create_time: Math.floor(Date.now() / 1000),
      text: { content: '/status' },
      ...changes
    }
  })
}

describe('WeCom smart bot socket', () => {
  it.each([false, true])(
    'restricts binding to direct user text from the subscribed bot (remote enabled: %s)',
    async (enabled) => {
      const { ctx, socket, controller } = harness()
      const onBind = vi.fn()
      const bot = { ...wecom, enabled, ownerId: enabled ? wecom.ownerId : '' }
      const connected = connectWecom(bot, { ...ctx, onBind })
      socket.open()
      const message = '绑定  012345ABCDEF'
      const text = { content: message }
      socket.push(callback({ text }))
      socket.ack()
      for (const data of [
        { aibotid: 'wrong' },
        { chattype: 'group' },
        { chatid: 'group_id' },
        { from: { userid: wecom.ownerId, bot: true } },
        { from: { userid: 'invalid user' } },
        { from: {} },
        { quote: { msgtype: 'text', text } },
        { is_forwarded: true },
        { msgid: '' },
        { msgtype: 'mixed' },
        { create_time: null },
        { create_time: Date.now() - 310000 },
        { text: { content: '绑定 bad-code' } },
        { text: { content: '绑定 012345ABCDEF /list' } },
        { from: { userid: 'new.user' }, text: { content: '/list' } }
      ])
        socket.push(callback({ text, ...data }))
      expect(onBind).not.toHaveBeenCalled()
      expect(ctx.receive).not.toHaveBeenCalled()
      const from = { userid: 'new.user' }
      const createdAt = Math.floor(Date.now() / 1000) * 1000 - 1000
      socket.push(callback({ text, from, create_time: createdAt / 1000 }))
      expect(onBind).toHaveBeenCalledOnce()
      expect(onBind).toHaveBeenCalledWith({
        platform: 'wecom',
        appId: wecom.appId,
        ownerId: from.userid,
        message,
        createdAt
      })
      socket.push(callback({ text, from, create_time: undefined }))
      expect(onBind).toHaveBeenCalledTimes(2)
      expect(onBind).toHaveBeenLastCalledWith(expect.objectContaining({ createdAt: Date.now() }))
      expect(ctx.receive).not.toHaveBeenCalled()
      socket.push(callback())
      expect(ctx.receive).toHaveBeenCalledTimes(enabled ? 1 : 0)
      expect(socket.send).toHaveBeenCalledOnce()
      controller.abort()
      await connected
    }
  )

  it('pushes to the owner in notification-only mode, correlating out-of-order receipts', async () => {
    const { ctx, socket, controller } = harness()
    const bot = { ...wecom, enabled: false, notify: true }
    const connection = new BotConnection(bot, connectWecom, ctx)
    socket.open()
    await expect(connection.notify('not yet', controller.signal)).rejects.toThrow()
    socket.ack()
    socket.push(callback())
    const first = connection.notify('one <@all>', controller.signal)
    const sent = socket.json()
    expect(sent).toEqual({
      cmd: 'aibot_send_msg',
      headers: { req_id: expect.stringMatching(/^aibot_send_msg_/) },
      body: { chatid: wecom.ownerId, msgtype: 'markdown', markdown: { content: 'one ＜@all>' } }
    })
    const second = connection.notify('two', controller.signal)
    expect(socket.json().headers.req_id).not.toBe(sent.headers.req_id)
    socket.push(JSON.stringify({ cmd: 'aibot_respond_msg', headers: sent.headers, errcode: 0 }))
    socket.ack()
    await second
    socket.push(JSON.stringify({ cmd: sent.cmd, headers: sent.headers, errcode: 40001 }))
    await expect(first).rejects.toThrow('Bot reply failed')
    expect(ctx.receive).not.toHaveBeenCalled()
    expect(ctx.fetch).not.toHaveBeenCalled()
    expect(socket.send).toHaveBeenCalledTimes(3)
    connection.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('drops pending notifications on cancellation, receipt timeout and disconnect', async () => {
    const { ctx, socket } = harness()
    const controller = new AbortController()
    const connected = connectWecom(wecom, ctx)
    socket.open()
    socket.ack()
    const notify = ctx.ready.mock.calls[0][0]
    const cancelled = notify('cancel', controller.signal)
    controller.abort()
    await expect(cancelled).rejects.toThrow('Bot reply failed')
    socket.ack()
    await expect(notify('already cancelled', controller.signal)).rejects.toThrow()
    expect(socket.send).toHaveBeenCalledTimes(2)
    const lost = expect(notify('timeout')).rejects.toThrow('Bot reply failed')
    await vi.advanceTimersByTimeAsync(5000)
    await lost
    const pending = notify('disconnect')
    socket.close()
    await expect(pending).rejects.toThrow('Bot reply failed')
    await connected
    await expect(notify('late')).rejects.toThrow()
    expect(socket.send).toHaveBeenCalledTimes(4)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('authenticates and sends a final stream reply using the original request ID', async () => {
    const { ctx, socket, controller, action } = harness()
    const connected = connectWecom(wecom, ctx)
    expect(ctx.socket).toHaveBeenCalledWith('wss://openws.work.weixin.qq.com')
    socket.open()
    expect(socket.json()).toMatchObject({
      cmd: 'aibot_subscribe',
      body: { bot_id: wecom.appId, secret: wecom.secret }
    })
    socket.push(callback())
    expect(ctx.receive).not.toHaveBeenCalled()
    socket.ack()
    expect(ctx.ready).toHaveBeenCalledOnce()
    socket.push(callback())
    expect(action()).toMatchObject({ id: 'id123', text: '/status' })
    const sent = action().reply('ready')
    expect(socket.json()).toMatchObject({
      cmd: 'aibot_respond_msg',
      headers: { req_id: 'reply-request' },
      body: {
        msgtype: 'stream',
        stream: { id: expect.any(String), finish: true, content: 'ready' }
      }
    })
    socket.ack()
    await sent
    await vi.advanceTimersByTimeAsync(30000)
    expect(socket.json().cmd).toBe('ping')
    socket.ack()
    controller.abort()
    await connected
    expect(vi.getTimerCount()).toBe(0)
  })
  it('accepts only private owner text on the configured app, including events without optional create_time', async () => {
    const { ctx, socket, controller } = harness()
    const connected = connectWecom(wecom, ctx)
    socket.open()
    socket.ack()
    for (const data of [
      { aibotid: 'other' },
      { from: { userid: 'other' } },
      { chattype: 'group' },
      { msgtype: 'image' },
      { create_time: 'x' },
      { create_time: Date.now() - 310000 },
      { msgid: '' }
    ])
      socket.push(callback(data))
    expect(ctx.receive).not.toHaveBeenCalled()
    socket.push(callback({ create_time: undefined }))
    expect(ctx.receive).toHaveBeenCalledOnce()
    controller.abort()
    await connected
  })
  it('stops permanently after an auth failure or takeover by a different client', async () => {
    for (const rejected of [true, false]) {
      const { ctx, socket } = harness()
      const connected = connectWecom(wecom, ctx)
      socket.open()
      socket.ack(rejected ? 40013 : 0)
      if (!rejected)
        socket.push(
          JSON.stringify({
            cmd: 'aibot_event_callback',
            body: { event: { eventtype: 'disconnected_event' } }
          })
        )
      await expect(connected).rejects.toBeInstanceOf(ConnectionRejected)
      expect(vi.getTimerCount()).toBe(0)
    }
  })
  it('rejects pending replies on failed delivery, timeout, or disconnect', async () => {
    const { ctx, socket, action } = harness()
    const connected = connectWecom(wecom, ctx)
    socket.open()
    socket.ack()
    socket.push(callback())
    const fail = action().reply('fail')
    socket.ack(500)
    await expect(fail).rejects.toThrow('Bot reply failed')
    const timeout = expect(action().reply('timeout')).rejects.toThrow('Bot reply failed')
    await vi.advanceTimersByTimeAsync(5000)
    await timeout
    const lost = action().reply('lost')
    socket.close()
    await expect(lost).rejects.toThrow('Bot reply failed')
    await connected
    expect(vi.getTimerCount()).toBe(0)
  })
  it('uses the shared backoff on heartbeat loss and stops retries on shutdown', async () => {
    const { ctx, socket } = harness()
    const second = new FakeSocket()
    ctx.socket
      .mockReturnValueOnce(socket as unknown as WebSocket)
      .mockReturnValueOnce(second as unknown as WebSocket)
    const runner = new BotConnection(wecom, connectWecom, ctx)
    socket.open()
    socket.ack()
    expect(runner.status).toBe('connected')
    await vi.advanceTimersByTimeAsync(90000)
    expect(runner.status).toBe('retrying')
    await vi.advanceTimersByTimeAsync(2000)
    expect(ctx.socket).toHaveBeenCalledTimes(2)
    second.open()
    second.ack()
    expect(runner.status).toBe('connected')
    runner.stop()
    await vi.advanceTimersByTimeAsync(90000)
    expect(second.readyState).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
  })
})
