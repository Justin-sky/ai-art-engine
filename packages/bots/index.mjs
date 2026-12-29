import { sendPlatform, validatePlatform } from './platforms.mjs'
export { splitPlatformEndpoint } from './platforms.mjs'

const labels = new Map([
  ['approval', '等待确认 · Review needed'],
  ['paused', '已暂停 · Paused'],
  ['completed', '已完成 · Completed'],
  ['failed', '执行失败 · Failed'],
  ['cancelled', '已停止 · Stopped']
])
const keys = new Set([
  'id',
  'name',
  'platform',
  'enabled',
  'events',
  'includePreview',
  'endpoint',
  'key',
  'secret',
  'target',
  'appId'
])

function check(ok) {
  if (!ok) throw new Error('BOT_INVALID')
}

export function validateChannels(channels) {
  check(Array.isArray(channels) && channels.length <= 16)
  const ids = new Set()
  for (const c of channels) {
    check(c && typeof c === 'object' && Object.keys(c).every((k) => keys.has(k)))
    check(typeof c.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(c.id) && !ids.has(c.id))
    ids.add(c.id)
    check(
      typeof c.name === 'string' && c.name.trim() && c.name.length <= 60 && !/\p{Cc}/u.test(c.name)
    )
    check(typeof c.enabled === 'boolean')
    check(c.includePreview === undefined || typeof c.includePreview === 'boolean')
    check(
      Array.isArray(c.events) &&
        c.events.length &&
        c.events.every((e) => labels.has(e)) &&
        new Set(c.events).size === c.events.length
    )
    for (const value of [c.endpoint, c.key, c.secret, c.appId, c.target]) {
      check(
        value === undefined ||
          (typeof value === 'string' && value.length <= 4096 && !/\p{Cc}/u.test(value))
      )
    }
    try {
      validatePlatform(c)
    } catch {
      throw new Error('BOT_INVALID')
    }
  }
}

function line(value, limit) {
  return Array.from(
    String(value ?? '')
      .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
      .trim()
  )
    .slice(0, limit)
    .join('')
}

// Construct a fresh allowlisted payload per destination. Never forward a job object,
// raw exception, prompt, approval diff or provider payload to a channel.
function message(channel, info) {
  const { event } = info
  const jobId = line(info.jobId, 80)
  const project = line(info.project, 128)
  const url = info.url
  const preview = channel.includePreview && event === 'completed' ? line(info.preview, 240) : ''
  const text = ['AI Art Engine · ' + labels.get(event), project, '#' + jobId, preview, url]
    .filter(Boolean)
    .join('\n')
  return { text, event, jobId, project, ...(url && { url }), ...(preview && { preview }) }
}

export function createBotHub({ fetch: request = globalThis.fetch, onSend } = {}) {
  const pending = new Set()
  let closed = false
  async function send(channel, payload) {
    const finish = onSend?.(channel.platform, channel.name, payload.text, payload.event === 'test')
    if (closed || pending.size >= 64) {
      finish?.(false)
      throw new Error('BOT_DELIVERY_FAILED')
    }
    const signal = AbortSignal.timeout(8000)
    // Native bot senders are provided by the desktop host only. Give them the
    // same filtered text, timeout, delivery receipts and concurrency limit.
    const task =
      typeof channel.deliver === 'function'
        ? channel.deliver(payload.text, signal)
        : sendPlatform(channel, payload, { fetch: request, signal })
    pending.add(task)
    try {
      await task
      finish?.(true)
    } catch {
      finish?.(false)
      throw new Error('BOT_DELIVERY_FAILED')
    } finally {
      pending.delete(task)
    }
  }

  return {
    publish(channels, info) {
      if (closed || !labels.has(info.event)) return
      for (const channel of channels) {
        if (!channel.enabled || !channel.events.includes(info.event)) continue
        void send(channel, message(channel, info)).catch(() => {
          console.warn('[bots] Delivery failed', channel.platform, channel.id)
        })
      }
    },
    async test(channel) {
      if (typeof channel.deliver !== 'function') validateChannels([channel])
      await send(channel, { event: 'test', text: 'AI Art Engine · 测试消息 · Test notification' })
    },
    async close() {
      closed = true
      await Promise.allSettled([...pending])
    }
  }
}
