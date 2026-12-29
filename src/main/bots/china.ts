import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  timingSafeEqual,
  verify
} from 'node:crypto'
import { BOT_BIND_MESSAGE, BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import type { BotCallback, BotReply, BotRequest } from './callback'

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid bot callback')
}

function credential(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]{1,2048}$/.test(value)
}

export function validateChina(config: RemoteBot): void {
  const { platform, ownerId, appId, token, aesKey, secret } = config
  check(credential(ownerId) && credential(appId) && /^[\w-]{1,128}$/.test(appId))
  if (platform === 'wecom') {
    check(/^[\w@.-]{1,128}$/.test(ownerId) && credential(token))
    check(credential(aesKey) && /^[A-Za-z0-9+/]{43}$/.test(aesKey))
    return
  }
  check(credential(secret) && /^[\w-]{1,128}$/.test(ownerId))
  if (platform === 'qq') check(/^\d{1,32}$/.test(appId))
  else check(platform === 'feishu' && credential(token) && credential(aesKey))
}

function same(value: unknown, expected: string): boolean {
  return (
    typeof value === 'string' &&
    Buffer.byteLength(value) === Buffer.byteLength(expected) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
  )
}

function fresh(timestamp: unknown): asserts timestamp is string {
  check(typeof timestamp === 'string' && /^\d{10}$/.test(timestamp))
  check(Math.abs(Date.now() - Number(timestamp) * 1000) <= 300000)
}

function message(
  id: unknown,
  text: unknown,
  ack: BotReply | undefined,
  reply: (text: string) => Promise<BotReply>
): BotCallback {
  check(credential(id) && typeof text === 'string' && text.trim() && !text.includes('\0'))
  return { id, text, ack, reply }
}

type RequestContext = Pick<BotRequest, 'fetch'> & { signal?: AbortSignal }

export async function post(req: RequestContext, url: string, data: object, authorization?: string) {
  try {
    const timeout = AbortSignal.timeout(10000)
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout
    signal.throwIfAborted()
    const response = await req.fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization && { Authorization: authorization })
      },
      body: JSON.stringify(data),
      redirect: 'error',
      signal
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error()
    }
    const result = await response.json()
    check(result && typeof result === 'object' && !result.code && !result.err_code)
    return result
  } catch {
    throw new Error('Bot reply failed')
  }
}

const qqAck = { body: { op: 12, d: 0 } }

function qq(config: RemoteBot, req: BotRequest): BotCallback {
  check(req.method === 'POST' && req.headers['x-bot-appid'] === config.appId)
  const payload = JSON.parse(req.raw.toString())
  const data = payload.d
  // RFC 8410 PKCS#8 prefix followed by QQ's 32-byte repeated Bot Secret seed.
  const key = createPrivateKey({
    key: Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      Buffer.alloc(32, config.secret)
    ]),
    format: 'der',
    type: 'pkcs8'
  })
  if (payload.op === 13) {
    // Only sign the URL challenge alphabet. A challenge must never be a JSON event body.
    const { event_ts, plain_token } = data
    fresh(event_ts)
    check(typeof plain_token === 'string' && /^[\w-]{1,128}$/.test(plain_token))
    const signature = sign(null, Buffer.from(event_ts + plain_token), key).toString('hex')
    return { handshake: { body: { plain_token, signature } } }
  }
  const timestamp = req.headers['x-signature-timestamp']
  const signature = req.headers['x-signature-ed25519']
  fresh(timestamp)
  check(typeof signature === 'string' && /^[\da-f]{128}$/i.test(signature))
  check(
    verify(
      null,
      Buffer.concat([Buffer.from(timestamp), req.raw]),
      createPublicKey(key),
      Buffer.from(signature, 'hex')
    )
  )
  check(payload.op === 0 && payload.t === 'C2C_MESSAGE_CREATE')
  return qqMessage(config, req, data) ?? { handshake: qqAck }
}

async function sendQQ(
  config: RemoteBot,
  req: RequestContext,
  text: string,
  accessToken?: () => Promise<string>,
  replyId?: string
): Promise<void> {
  const base = 'https://api.bot.qq.com'
  const owner = config.ownerId
  const token = accessToken
    ? await accessToken()
    : (
        await post(req, base + '/app/getAppAccessToken', {
          appId: config.appId,
          clientSecret: config.secret
        })
      ).access_token
  check(credential(token) && config.ownerId === owner)
  const sent = await post(
    req,
    base + '/v2/users/' + owner + '/messages',
    {
      msg_type: 0,
      content: text,
      // Proactive C2C messages have no inbound message ID or reply sequence.
      ...(replyId && { msg_id: replyId, msg_seq: 1 })
    },
    'QQBot ' + token
  )
  check(credential(sent.id))
}

export function qqMessage(
  config: RemoteBot,
  req: RequestContext,
  data: {
    id: string
    content: string
    author?: { bot?: boolean; user_openid?: string }
    message_type?: number
    attachments?: unknown[]
    group_openid?: string
    message_reference?: unknown
    message_scene?: { ext?: string[] }
    is_forwarded?: boolean
  },
  options: {
    accessToken?: () => Promise<string>
    bind?: (ownerId: string, text: string) => void
  } = {}
) {
  const ownerId = data.author?.user_openid
  check(!data.author?.bot && credential(ownerId) && !data.group_openid)
  check((data.message_type === undefined || data.message_type === 0) && !data.attachments?.length)
  check(credential(data.id) && typeof data.content === 'string')
  if (data.content.trimStart().startsWith(BOT_BIND_PREFIX)) {
    if (
      config.mode === 'long' &&
      /^[\w-]{1,128}$/.test(ownerId) &&
      !data.is_forwarded &&
      !data.message_reference &&
      !data.message_scene?.ext?.some((field) => field.startsWith('ref_msg_idx=')) &&
      BOT_BIND_MESSAGE.test(data.content.trim())
    )
      options.bind?.(ownerId, data.content)
    return
  }
  check(config.enabled && config.ownerId && ownerId === config.ownerId)
  return message(data.id, data.content, qqAck, async (text) => {
    await sendQQ(config, req, text, options.accessToken, data.id)
    return {}
  })
}

function feishu(config: RemoteBot, req: BotRequest): BotCallback {
  check(req.method === 'POST')
  const timestamp = req.headers['x-lark-request-timestamp']
  const nonce = req.headers['x-lark-request-nonce']
  const signature = req.headers['x-lark-signature']
  const signed = signature !== undefined
  if (signed) {
    fresh(timestamp)
    check(credential(nonce))
    const digest = createHash('sha256')
      .update(timestamp + nonce + config.aesKey)
      .update(req.raw)
      .digest('hex')
    check(same(signature, digest))
  }
  const { encrypt } = JSON.parse(req.raw.toString())
  check(typeof encrypt === 'string')
  const bytes = Buffer.from(encrypt, 'base64')
  const key = createHash('sha256').update(config.aesKey!).digest()
  const cipher = createDecipheriv('aes-256-cbc', key, bytes.subarray(0, 16))
  const payload = JSON.parse(
    Buffer.concat([cipher.update(bytes.subarray(16)), cipher.final()]).toString()
  )
  // Feishu omits the signature on URL verification only. Always verify the encrypted token.
  if (payload.type === 'url_verification') {
    check(same(payload.token, config.token!) && credential(payload.challenge))
    return { handshake: { body: { challenge: payload.challenge } } }
  }
  check(signed && same(payload.header?.token, config.token!))
  const ack = { body: {} }
  return feishuMessage(config, req, payload, { ack }) ?? { handshake: ack }
}

async function sendFeishu(config: RemoteBot, req: RequestContext, text: string): Promise<void> {
  const base = 'https://open.feishu.cn/open-apis'
  const owner = config.ownerId
  const auth = await post(req, base + '/auth/v3/tenant_access_token/internal', {
    app_id: config.appId,
    app_secret: config.secret
  })
  check(auth.code === 0 && credential(auth.tenant_access_token) && config.ownerId === owner)
  const sent = await post(
    req,
    base + '/im/v1/messages?receive_id_type=open_id',
    {
      receive_id: owner,
      msg_type: 'text',
      content: JSON.stringify({ text })
    },
    'Bearer ' + auth.tenant_access_token
  )
  check(sent.code === 0)
}

/** Send to the bound user, including when command processing is disabled. */
export async function sendChinaNotification(
  bot: RemoteBot,
  transport: { fetch: typeof fetch; signal: AbortSignal; accessToken?: () => Promise<string> },
  text: string
): Promise<void> {
  try {
    check(!transport.signal.aborted && credential(bot.secret) && credential(bot.appId))
    check(credential(bot.ownerId) && /^[\w-]{1,128}$/.test(bot.ownerId))
    // A preview may contain platform mention tags.
    const content = text.replaceAll('<', '＜')
    if (bot.platform === 'qq') {
      check(/^\d{1,32}$/.test(bot.appId))
      await sendQQ(bot, transport, content, transport.accessToken)
    } else {
      check(bot.platform === 'feishu' && /^[\w-]{1,128}$/.test(bot.appId))
      await sendFeishu(bot, transport, content)
    }
  } catch {
    throw new Error('BOT_DELIVERY_FAILED')
  }
}

/** The caller authenticates the callback or WebSocket before passing the event here. */
export function feishuMessage(
  config: RemoteBot,
  req: RequestContext,
  payload: {
    schema: string
    header: { event_type: string; app_id: string }
    event: {
      sender: { sender_type: string; sender_id: { open_id: string } }
      message: {
        chat_type: string
        message_type: string
        message_id: string
        content: string
        root_id?: string
        parent_id?: string
        thread_id?: string
        upper_message_id?: string
        is_forwarded?: boolean
        mentions?: unknown[]
      }
    }
  },
  options: { ack?: BotReply; bind?: (ownerId: string, text: string) => void }
): BotCallback | undefined {
  const { header, event } = payload
  check(payload.schema === '2.0' && header.event_type === 'im.message.receive_v1')
  check(credential(header.app_id) && header.app_id === config.appId)
  check(event.sender.sender_type === 'user')
  const ownerId = event.sender.sender_id.open_id
  const msg = event.message
  check(msg.chat_type === 'p2p' && msg.message_type === 'text' && credential(msg.message_id))
  const text: unknown = JSON.parse(msg.content).text
  check(typeof text === 'string')
  // Never send pairing material to the command handler, inbox or normal reply
  // path, including malformed codes or redelivery after pairing completed.
  if (text.trimStart().startsWith(BOT_BIND_PREFIX)) {
    if (
      config.mode === 'long' &&
      typeof ownerId === 'string' &&
      /^ou_[\w-]{1,125}$/.test(ownerId) &&
      !msg.root_id &&
      !msg.parent_id &&
      !msg.thread_id &&
      !msg.upper_message_id &&
      !msg.is_forwarded &&
      !msg.mentions?.length &&
      BOT_BIND_MESSAGE.test(text.trim())
    )
      options.bind?.(ownerId, text)
    return
  }
  check(config.enabled && config.ownerId && ownerId === config.ownerId)
  return message(msg.message_id, text, options.ack, async (text) => {
    await sendFeishu(config, req, text)
    return {}
  })
}

// WeCom application messages contain flat text/CDATA elements. Reject duplicate fields,
// nesting, DTDs and entities. Never search inside user content for identity fields.
function wecomFields(xml: string): Record<string, string> {
  const doc = xml.trim()
  check(doc.startsWith('<xml>') && doc.endsWith('</xml>'))
  const fields = Object.create(null)
  const element = /\s*<(\w+)>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<&]*))<\/\1>\s*/y
  element.lastIndex = 5
  while (element.lastIndex < doc.length - 6) {
    const match = element.exec(doc)
    check(match && !(match[1] in fields) && !match[2]?.includes(']]>'))
    fields[match[1]] = match[2] ?? match[3]
  }
  check(element.lastIndex === doc.length - 6)
  return fields
}

function wecomSignature(token: string, time: string, nonce: string, data: string): string {
  return createHash('sha1').update([token, time, nonce, data].sort().join('')).digest('hex')
}

function wecom(config: RemoteBot, req: BotRequest): BotCallback {
  const query = req.url.searchParams
  const timestamp = query.get('timestamp')
  const nonce = query.get('nonce')
  fresh(timestamp)
  check(credential(nonce) && (req.method === 'GET' || req.method === 'POST'))
  const encrypted =
    req.method === 'GET' ? query.get('echostr') : wecomFields(req.raw.toString()).Encrypt
  check(
    encrypted &&
      same(query.get('msg_signature'), wecomSignature(config.token!, timestamp, nonce, encrypted))
  )
  const key = Buffer.from(config.aesKey!, 'base64')
  const iv = key.subarray(0, 16)
  const cipher = createDecipheriv('aes-256-cbc', key, iv).setAutoPadding(false)
  const bytes = Buffer.concat([cipher.update(encrypted, 'base64'), cipher.final()])
  // WeCom uses 32-byte padding and a network-order length after a 16-byte random prefix.
  const pad = bytes[bytes.length - 1]
  check(
    bytes.length % 32 === 0 &&
      pad >= 1 &&
      pad <= 32 &&
      bytes.subarray(-pad).equals(Buffer.alloc(pad, pad))
  )
  const end = 20 + bytes.readUInt32BE(16)
  check(bytes.subarray(end, -pad).equals(Buffer.from(config.appId!)))
  const plain = bytes.toString('utf8', 20, end)
  if (req.method === 'GET') {
    check(/^[\w-]{1,128}$/.test(plain))
    return { handshake: { type: 'text/plain', body: plain } }
  }
  const data = wecomFields(plain)
  check(data.ToUserName === config.appId && data.FromUserName === config.ownerId)
  check(data.MsgType === 'text' && !data.ChatId && !data.RoomId)
  fresh(data.CreateTime)
  if (data.Content?.trimStart().startsWith(BOT_BIND_PREFIX))
    return { handshake: { type: 'text/plain', body: 'success' } }
  return message(data.MsgId, data.Content, undefined, async (text) => {
    const time = String(Math.floor(Date.now() / 1000))
    const salt = randomBytes(12).toString('hex')
    const content = text.replaceAll(']]>', ']]]]><![CDATA[>')
    const xml = Buffer.from(
      '<xml><ToUserName><![CDATA[' +
        config.ownerId +
        ']]></ToUserName>' +
        '<FromUserName><![CDATA[' +
        config.appId +
        ']]></FromUserName><CreateTime>' +
        time +
        '</CreateTime><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[' +
        content +
        ']]></Content></xml>'
    )
    const size = Buffer.alloc(4)
    size.writeUInt32BE(xml.length)
    const payload = Buffer.concat([randomBytes(16), size, xml, Buffer.from(config.appId!)])
    const padding = 32 - (payload.length % 32)
    const encoder = createCipheriv('aes-256-cbc', key, iv).setAutoPadding(false)
    const result = Buffer.concat([
      encoder.update(payload),
      encoder.update(Buffer.alloc(padding, padding)),
      encoder.final()
    ]).toString('base64')
    const signature = wecomSignature(config.token!, time, salt, result)
    return {
      type: 'application/xml',
      body:
        '<xml><Encrypt><![CDATA[' +
        result +
        ']]></Encrypt><MsgSignature><![CDATA[' +
        signature +
        ']]></MsgSignature><TimeStamp>' +
        time +
        '</TimeStamp><Nonce><![CDATA[' +
        salt +
        ']]></Nonce></xml>'
    }
  })
}

export async function chinaCallback(config: RemoteBot, req: BotRequest): Promise<BotCallback> {
  try {
    check(config.enabled)
    validateChina(config)
    if (config.platform === 'qq') return qq(config, req)
    if (config.platform === 'feishu') return feishu(config, req)
    return wecom(config, req)
  } catch {
    // Normalize all failures, including JSON and cipher errors. Never log the request body.
    throw new Error('Invalid bot callback')
  }
}
