import type { RemoteBot } from '@shared/bots'
import { qqMessage, sendChinaNotification } from './china'
import {
  ConnectionRateLimited,
  ConnectionRejected,
  runSocket,
  type ConnectionContext
} from './connection'

const sessions = new WeakMap<RemoteBot, { id: string; sequence: number }>()

async function request(
  ctx: Pick<ConnectionContext, 'fetch' | 'signal'>,
  path: string,
  init: RequestInit
) {
  try {
    const response = await ctx.fetch('https://api.bot.qq.com' + path, {
      ...init,
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]),
      redirect: 'error'
    })
    if (!response.ok) {
      await response.body?.cancel()
      if ([400, 401, 403].includes(response.status)) throw new ConnectionRejected()
      if (response.status === 429) throw new ConnectionRateLimited()
      throw new Error()
    }
    const result = await response.json()
    if (!result || typeof result !== 'object') throw new Error()
    return result
  } catch (error) {
    if (error instanceof ConnectionRejected || error instanceof ConnectionRateLimited) throw error
    throw new Error('QQ gateway unavailable')
  }
}

// QQ sends C2C and group events under the same intent. Only accept C2C_MESSAGE_CREATE.
// https://github.com/tencent-connect/qqbot-nodejs/blob/main/USAGE.md
export async function connectQQ(bot: RemoteBot, ctx: ConnectionContext): Promise<void> {
  let token = ''
  let expires = 0
  async function accessToken(signal = ctx.signal) {
    signal.throwIfAborted()
    if (Date.now() < expires) return token
    const result = await request({ fetch: ctx.fetch, signal }, '/app/getAppAccessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: bot.appId, clientSecret: bot.secret })
    })
    if (
      result.code ||
      result.err_code ||
      typeof result.access_token !== 'string' ||
      !/^[!-~]{1,4096}$/.test(result.access_token)
    )
      throw new ConnectionRejected()
    token = result.access_token
    const lifetime = Math.min(Number(result.expires_in) || 0, 7200)
    expires = Date.now() + Math.max(0, lifetime - 55) * 1000
    return token
  }

  const auth = 'QQBot ' + (await accessToken())
  ctx.signal.throwIfAborted()
  const { url } = await request(ctx, '/gateway', { headers: { Authorization: auth } })
  if (
    typeof url !== 'string' ||
    !URL.canParse(url) ||
    !/\.(?:sgroup|bot)\.qq\.com$/.test(new URL(url).hostname)
  )
    throw new Error('Invalid QQ gateway')

  return runSocket(ctx, url, ({ socket, signal, end }) => {
    let session = sessions.get(bot)
    let ready = false
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let acknowledged = true
    signal.addEventListener('abort', () => clearInterval(heartbeat), { once: true })
    socket.addEventListener(
      'close',
      ({ code }) => {
        if (signal.aborted) return
        if ([4914, 4915].includes(code)) return end(new ConnectionRejected())
        if (code === 4008) return end(new ConnectionRateLimited())
        if ([4006, 4007, 4009].includes(code) || (code >= 4900 && code <= 4913))
          sessions.delete(bot)
      },
      { once: true }
    )

    function beat() {
      if (signal.aborted) return
      if (!acknowledged) return end()
      acknowledged = false
      try {
        socket.send(JSON.stringify({ op: 1, d: session?.sequence ?? null }))
      } catch {
        end()
      }
    }

    socket.onmessage = ({ data }) => {
      if (signal.aborted || typeof data !== 'string' || data.length > 128 * 1024) return
      try {
        const { op, t, s, d } = JSON.parse(data)
        if (op === 10) {
          const interval = d?.heartbeat_interval
          if (heartbeat || !Number.isSafeInteger(interval) || interval < 1000 || interval > 300000)
            return end()
          heartbeat = setInterval(beat, interval)
          socket.send(
            JSON.stringify(
              session
                ? { op: 6, d: { token: auth, session_id: session.id, seq: session.sequence } }
                : { op: 2, d: { token: auth, intents: 1 << 25, shard: [0, 1] } }
            )
          )
          return
        }
        if (op === 1 && heartbeat) return beat()
        if (op === 11) {
          acknowledged = true
          return
        }
        if (op === 7 || op === 9) {
          if (op === 9) sessions.delete(bot)
          return end()
        }
        if (op !== 0 || !heartbeat || !Number.isSafeInteger(s)) return
        if (t === 'READY') {
          if (typeof d?.session_id !== 'string' || !d.session_id) return end()
          session = { id: d.session_id, sequence: s }
          sessions.set(bot, session)
        }
        if (!session) return
        // After RESUME, replayed events can precede the RESUMED marker.
        session.sequence = s
        if (!ready) {
          ctx.ready((text, cancel) => {
            const requestSignal = cancel ? AbortSignal.any([signal, cancel]) : signal
            return sendChinaNotification(
              bot,
              {
                fetch: ctx.fetch,
                signal: requestSignal,
                accessToken: () => accessToken(requestSignal)
              },
              text
            )
          })
          ready = true
        }
        if (t !== 'C2C_MESSAGE_CREATE' || typeof d?.timestamp !== 'string') return
        const createdAt = Date.parse(d.timestamp)
        if (!(Math.abs(Date.now() - createdAt) <= 300000)) return
        const action = qqMessage(bot, { fetch: ctx.fetch, signal }, d, {
          accessToken: () => accessToken(signal),
          bind: (ownerId, message) =>
            ctx.onBind?.({ platform: bot.platform, appId: bot.appId, ownerId, message, createdAt })
        })
        if (action) void ctx.receive(action).catch(() => {})
      } catch {
        // Ignore malformed frames and events from other users without logging them.
      }
    }
  })
}
