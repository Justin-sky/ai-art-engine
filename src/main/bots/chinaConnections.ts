import { randomUUID } from 'node:crypto'
import { BOT_BIND_MESSAGE, BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import { feishuMessage, sendChinaNotification } from './china'
import {
  ConnectionRateLimited,
  ConnectionRejected,
  runSocket,
  type ConnectionContext
} from './connection'
import { feishuDecoder, feishuPing } from './feishuFrames'

function timestamp(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return NaN
  if (!/^\d{10}(?:\d{3})?$/.test(String(value))) return NaN
  return String(value).length === 10 ? Number(value) * 1000 : Number(value)
}

function fresh(value: unknown) {
  return Math.abs(Date.now() - timestamp(value)) <= 300_000
}

async function feishuEndpoint(bot: RemoteBot, ctx: ConnectionContext) {
  try {
    const response = await ctx.fetch('https://open.feishu.cn/callback/ws/endpoint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', locale: 'zh' },
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]),
      redirect: 'error',
      body: JSON.stringify({ AppID: bot.appId, AppSecret: bot.secret })
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 429) throw new ConnectionRateLimited()
      if ([400, 401, 403].includes(response.status)) throw new ConnectionRejected()
      throw new Error()
    }
    const result = await response.json()
    if (result?.code !== 0) {
      if (result?.code === 1000040350) throw new ConnectionRateLimited()
      // The SDK treats system busy and internal errors as transient.
      if (typeof result?.code === 'number' && ![1, 1000040343].includes(result.code))
        throw new ConnectionRejected()
      throw new Error()
    }
    const url = new URL(result.data.URL)
    const service = url.searchParams.get('service_id')
    if (
      !url.hostname.endsWith('.feishu.cn') ||
      !service ||
      !/^\d+$/.test(service) ||
      Number(service) > 2147483647
    )
      throw new Error()
    return {
      url: url.href,
      service: Number(service),
      interval: result.data.ClientConfig?.PingInterval
    }
  } catch (error) {
    if (error instanceof ConnectionRejected || error instanceof ConnectionRateLimited) throw error
    throw new Error('Bot endpoint unavailable')
  }
}

export async function connectFeishu(bot: RemoteBot, ctx: ConnectionContext): Promise<void> {
  const { url, service, interval } = await feishuEndpoint(bot, ctx)
  return runSocket(ctx, url, ({ socket, signal, end }) => {
    const decode = feishuDecoder()
    const ping = feishuPing(service)
    let timer: ReturnType<typeof setInterval>
    let missed = 0
    function heartbeat() {
      if (missed >= 2) return end()
      missed++
      try {
        socket.send(ping)
      } catch {
        end()
      }
    }
    function schedule(seconds: number) {
      clearInterval(timer)
      timer = setInterval(
        heartbeat,
        Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 600 ? seconds * 1000 : 120000
      )
    }
    signal.addEventListener('abort', () => clearInterval(timer), { once: true })
    socket.onopen = () => {
      schedule(interval)
      heartbeat()
      if (signal.aborted) return
      ctx.ready((text, cancel) =>
        sendChinaNotification(
          bot,
          { fetch: ctx.fetch, signal: cancel ? AbortSignal.any([signal, cancel]) : signal },
          text
        )
      )
    }
    socket.onmessage = ({ data }) => {
      if (signal.aborted || !(data instanceof ArrayBuffer || data instanceof Uint8Array)) return
      let frame
      try {
        frame = decode(data)
      } catch {
        return
      }
      if (!frame) return
      if (frame.type === 'pong') {
        missed = 0
        if (frame.interval !== undefined) schedule(frame.interval)
        return
      }
      // Acknowledge subscribed events even when they aren't owner commands.
      try {
        socket.send(frame.ack)
      } catch {
        return end()
      }
      const messageTime = frame.event?.event?.message?.create_time
      const eventTime = frame.event?.header?.create_time
      if (
        ![messageTime, eventTime].filter((t) => t !== undefined).every(fresh) ||
        (messageTime === undefined && eventTime === undefined)
      )
        return
      try {
        const action = feishuMessage(bot, { fetch: ctx.fetch, signal }, frame.event, {
          bind: (ownerId, message) =>
            ctx.onBind?.({
              platform: bot.platform,
              appId: bot.appId,
              ownerId,
              message,
              createdAt: timestamp(messageTime ?? eventTime)
            })
        })
        if (action) void ctx.receive(action).catch(() => {})
      } catch {
        // Wrong app, user, chat type or malformed event. Do not log message contents.
      }
    }
  })
}

export async function connectWecom(bot: RemoteBot, ctx: ConnectionContext): Promise<void> {
  return runSocket(ctx, 'wss://openws.work.weixin.qq.com', ({ socket, signal, end }) => {
    const subscription = 'aibot_subscribe_' + randomUUID()
    const receipts = new Map<string, { cmd: string; finish: (ok: boolean) => void }>()
    const pings = new Set<string>()
    let authenticated = false
    let timer: ReturnType<typeof setInterval>
    signal.addEventListener(
      'abort',
      () => {
        clearInterval(timer)
        for (const receipt of receipts.values()) receipt.finish(false)
      },
      { once: true }
    )
    function send(cmd: string, id: string, body?: object) {
      try {
        socket.send(JSON.stringify({ cmd, headers: { req_id: id }, body }))
      } catch {
        end()
      }
    }
    function heartbeat() {
      if (pings.size >= 2) return end()
      const id = 'ping_' + randomUUID()
      pings.add(id)
      send('ping', id)
    }
    function sendWithReceipt(
      cmd: 'aibot_send_msg' | 'aibot_respond_msg',
      id: string,
      body: object,
      cancel?: AbortSignal
    ) {
      return new Promise<void>((resolve, reject) => {
        if (signal.aborted || cancel?.aborted || receipts.has(id))
          return reject(new Error('Bot offline'))
        const fail = () => finish(false)
        const timeout = setTimeout(fail, 5000)
        function finish(ok: boolean) {
          clearTimeout(timeout)
          cancel?.removeEventListener('abort', fail)
          receipts.delete(id)
          if (ok) resolve()
          else reject(new Error('Bot reply failed'))
        }
        receipts.set(id, { cmd, finish })
        cancel?.addEventListener('abort', fail, { once: true })
        send(cmd, id, body)
      })
    }
    socket.onopen = () =>
      send('aibot_subscribe', subscription, { bot_id: bot.appId, secret: bot.secret })
    socket.onmessage = ({ data }) => {
      if (signal.aborted || typeof data !== 'string' || data.length > 128 * 1024) return
      let frame
      try {
        frame = JSON.parse(data)
      } catch {
        return
      }
      const id = frame?.headers?.req_id
      const body = frame?.body
      if (
        frame?.cmd === 'aibot_event_callback' &&
        body?.event?.eventtype === 'disconnected_event'
      ) {
        // Another client took over. Do not continually displace it by reconnecting.
        return end(new ConnectionRejected())
      }
      if (typeof id !== 'string' || !id || id.length > 2048) return
      if (!authenticated) {
        if (id !== subscription || (frame.cmd && frame.cmd !== 'aibot_subscribe')) return
        if (frame.errcode === -1) return end()
        if (frame.errcode !== 0) return end(new ConnectionRejected())
        authenticated = true
        timer = setInterval(heartbeat, 30000)
        ctx.ready((text, cancel) =>
          sendWithReceipt(
            'aibot_send_msg',
            'aibot_send_msg_' + randomUUID(),
            {
              chatid: bot.ownerId,
              msgtype: 'markdown',
              markdown: { content: text.replaceAll('<', '＜') }
            },
            cancel
          )
        )
        return
      }
      if (frame.cmd !== 'aibot_msg_callback') {
        const receipt = receipts.get(id)
        if (receipt && (!frame.cmd || frame.cmd === receipt.cmd))
          receipt.finish(frame.errcode === 0)
        if (pings.has(id) && (!frame.cmd || frame.cmd === 'ping') && frame.errcode === 0)
          pings.clear()
        return
      }
      if (body?.aibotid !== bot.appId || body?.chattype !== 'single' || body.msgtype !== 'text')
        return
      // Some live callbacks omit create_time. Never substitute a malformed timestamp.
      const createdAt = body.create_time === undefined ? Date.now() : timestamp(body.create_time)
      if (!(Math.abs(Date.now() - createdAt) <= 300_000)) return
      const ownerId = body.from?.userid
      const text = body.text?.content
      if (
        typeof ownerId !== 'string' ||
        !/^[\w@.-]{1,128}$/.test(ownerId) ||
        typeof body.msgid !== 'string' ||
        !body.msgid.trim() ||
        typeof text !== 'string' ||
        !text.trim() ||
        text.includes('\0')
      )
        return
      if (text.trimStart().startsWith(BOT_BIND_PREFIX)) {
        if (
          bot.mode === 'long' &&
          !body.chatid &&
          !body.from.bot &&
          !body.from.is_bot &&
          !body.quote &&
          !body.is_forwarded &&
          BOT_BIND_MESSAGE.test(text.trim())
        )
          ctx.onBind?.({
            platform: bot.platform,
            appId: bot.appId,
            ownerId,
            message: text,
            createdAt
          })
        return
      }
      if (!bot.enabled || !bot.ownerId || ownerId !== bot.ownerId) return
      void ctx
        .receive({
          id: body.msgid,
          text,
          reply: async (answer) => {
            await sendWithReceipt('aibot_respond_msg', id, {
              msgtype: 'stream',
              stream: { id: randomUUID().replaceAll('-', ''), finish: true, content: answer }
            })
            return {}
          }
        })
        .catch(() => {})
    }
  })
}
