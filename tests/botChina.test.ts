import { createCipheriv, createDecipheriv, createHash, createPrivateKey, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { chinaCallback, sendChinaNotification, validateChina } from '../src/main/bots/china'
import type { BotRequest } from '../src/main/bots/callback'
import type { RemoteBot } from '../src/shared/bots'

const qq: RemoteBot = {
  platform: 'qq',
  enabled: true,
  appId: '123456',
  ownerId: 'openid',
  secret: 'qq-secret'
}
const feishu: RemoteBot = {
  platform: 'feishu',
  enabled: true,
  appId: 'cli_123',
  ownerId: 'ou_1',
  secret: 'app-secret',
  token: 'private-token',
  aesKey: 'test-key'
}
const wecom: RemoteBot = {
  platform: 'wecom',
  enabled: true,
  appId: 'corp123',
  ownerId: 'alice',
  secret: '',
  token: 'test-token',
  aesKey: Buffer.alloc(32, 1).toString('base64').slice(0, -1)
}
const now = () => String(Math.floor(Date.now() / 1000))

function request(raw: Buffer, ...responses: object[]): BotRequest {
  return {
    method: 'POST',
    url: new URL('http://localhost/'),
    headers: {},
    raw,
    fetch: vi.fn(async () => {
      const response = responses.shift()
      if (!response) throw new Error('Unexpected request')
      return Response.json(response)
    })
  }
}

async function command(config: RemoteBot, req: BotRequest) {
  const result = await chinaCallback(config, req)
  if ('handshake' in result) throw new Error('Unexpected handshake')
  expect(result.text).toBe('/status')
  return result
}

function qqRequest(overrides = {}, timestamp = now()) {
  const raw = Buffer.from(
    JSON.stringify({
      op: 0,
      t: 'C2C_MESSAGE_CREATE',
      d: { author: { user_openid: qq.ownerId }, id: 'msg_1', content: '/status', message_type: 0 },
      ...overrides
    })
  )
  const req = request(raw, { access_token: 'temporary' }, { id: 'ok' })
  const seed = qq.secret.repeat(32).slice(0, 32)
  const key = createPrivateKey({
    format: 'der',
    type: 'pkcs8',
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seed)])
  })
  req.headers = {
    'x-bot-appid': qq.appId,
    'x-signature-timestamp': timestamp,
    'x-signature-ed25519': sign(null, Buffer.concat([Buffer.from(timestamp), raw]), key).toString(
      'hex'
    )
  }
  return req
}

function feishuRequest(payload?: object, timestamp = now(), text = '/status') {
  const data = payload ?? {
    schema: '2.0',
    header: { event_type: 'im.message.receive_v1', token: feishu.token, app_id: feishu.appId },
    event: {
      sender: { sender_type: 'user', sender_id: { open_id: feishu.ownerId } },
      message: {
        chat_type: 'p2p',
        message_type: 'text',
        message_id: 'om_1',
        content: JSON.stringify({ text })
      }
    }
  }
  const iv = Buffer.alloc(16, 10)
  const cipher = createCipheriv(
    'aes-256-cbc',
    createHash('sha256').update(feishu.aesKey!).digest(),
    iv
  )
  const encrypt = Buffer.concat([iv, cipher.update(JSON.stringify(data)), cipher.final()]).toString(
    'base64'
  )
  const raw = Buffer.from(JSON.stringify({ encrypt }))
  const req = request(raw, { code: 0, tenant_access_token: 'temp' }, { code: 0 })
  req.headers = {
    'x-lark-request-timestamp': timestamp,
    'x-lark-request-nonce': 'nonce',
    'x-lark-signature': createHash('sha256')
      .update(timestamp + 'nonce' + feishu.aesKey)
      .update(raw)
      .digest('hex')
  }
  return req
}

const wecomKey = Buffer.from(wecom.aesKey!, 'base64')
const wecomMessage = () =>
  '<xml>\n<ToUserName><![CDATA[corp123]]></ToUserName>\n<FromUserName><![CDATA[alice]]></FromUserName>' +
  '<CreateTime>' +
  now() +
  '</CreateTime><MsgType><![CDATA[text]]></MsgType>' +
  '<Content><![CDATA[/status]]></Content><MsgId>12345</MsgId><AgentID>2</AgentID>\n</xml>'

function wecomRequest(content = wecomMessage(), verify = false, corp = 'corp123') {
  const bytes = Buffer.alloc(20)
  bytes.writeUInt32BE(Buffer.byteLength(content), 16)
  const frame = Buffer.concat([bytes, Buffer.from(content), Buffer.from(corp)])
  const pad = 32 - (frame.length % 32)
  const cipher = createCipheriv('aes-256-cbc', wecomKey, wecomKey.subarray(0, 16)).setAutoPadding(
    false
  )
  const encrypted = Buffer.concat([
    cipher.update(Buffer.concat([frame, Buffer.alloc(pad, pad)])),
    cipher.final()
  ]).toString('base64')
  const nonce = '1234'
  const timestamp = now()
  const signature = createHash('sha1')
    .update([timestamp, nonce, wecom.token, encrypted].sort().join(''))
    .digest('hex')
  const req = request(
    Buffer.from('<xml>\n<Encrypt><![CDATA[' + encrypted + ']]></Encrypt>\n</xml>')
  )
  req.url.search = new URLSearchParams({ msg_signature: signature, timestamp, nonce }).toString()
  if (verify) {
    req.method = 'GET'
    req.url.searchParams.set('echostr', encrypted)
    req.raw = Buffer.alloc(0)
  }
  return req
}

describe('Bot notifications without an incoming message or gateway', () => {
  const signal = new AbortController().signal

  it('sends QQ proactive C2C with the configured AppID and OpenID, without reply fields', async () => {
    const { fetch } = request(Buffer.alloc(0), { access_token: 'acquired' }, { id: 'push-id' })
    await sendChinaNotification(
      { ...qq, enabled: false },
      { fetch, signal },
      'task complete <@all>'
    )
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      'https://api.bot.qq.com/app/getAppAccessToken',
      expect.objectContaining({
        redirect: 'error',
        body: JSON.stringify({ appId: qq.appId, clientSecret: qq.secret })
      })
    )
    expect(fetch).toHaveBeenLastCalledWith(
      'https://api.bot.qq.com/v2/users/openid/messages',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'QQBot acquired' }),
        body: JSON.stringify({ msg_type: 0, content: 'task complete ＜@all>' })
      })
    )
  })

  it('uses the Feishu tenant credential and bound open_id without requiring callback secrets', async () => {
    const { fetch } = request(
      Buffer.alloc(0),
      { code: 0, tenant_access_token: 'temporary' },
      { code: 0 }
    )
    await sendChinaNotification(
      { ...feishu, enabled: false, token: undefined, aesKey: undefined },
      { fetch, signal },
      'task done'
    )
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
      expect.objectContaining({
        redirect: 'error',
        body: JSON.stringify({ app_id: feishu.appId, app_secret: feishu.secret })
      })
    )
    expect(fetch).toHaveBeenLastCalledWith(
      'https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer temporary' }),
        body: JSON.stringify({
          receive_id: feishu.ownerId,
          msg_type: 'text',
          content: JSON.stringify({ text: 'task done' })
        })
      })
    )
  })

  it('rejects platform denials, missing QQ receipts and HTTP errors without disclosing response fields', async () => {
    for (const [bot, response] of [
      [qq, Response.json({ code: 304008, message: qq.secret, id: 'fake' })],
      [qq, Response.json({ err_code: 400, message: qq.secret, id: 'fake' })],
      [qq, Response.json({})],
      [qq, new Response(qq.secret, { status: 403 })],
      [feishu, Response.json({ code: 230002, msg: feishu.secret })]
    ] as const) {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(
          Response.json({ code: 0, access_token: 'temporary', tenant_access_token: 'temporary' })
        )
        .mockResolvedValueOnce(response)
      await expect(sendChinaNotification(bot, { fetch, signal }, 'test')).rejects.toThrow(
        /^BOT_DELIVERY_FAILED$/
      )
    }
  })

  it('does not send to unsupported apps, invalid paths or after cancellation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    for (const bot of [
      { ...qq, ownerId: '../other' },
      { ...wecom, secret: 'unused' }
    ]) {
      await expect(sendChinaNotification(bot, { fetch, signal }, 'test')).rejects.toThrow()
    }
    await expect(
      sendChinaNotification(qq, { fetch, signal: AbortSignal.abort() }, 'test')
    ).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('Owner-only direct message adapters', () => {
  it('requires complete app credentials, excluding an app secret for passive WeCom replies', () => {
    for (const config of [qq, feishu, wecom]) {
      expect(() => validateChina(config)).not.toThrow()
      expect(() => validateChina({ ...config, ownerId: '' })).toThrow()
      expect(() => validateChina({ ...config, appId: '' })).toThrow()
    }
    expect(() => validateChina({ ...qq, secret: '' })).toThrow()
    expect(() => validateChina({ ...wecom, aesKey: 'short' })).toThrow()
    expect(() => validateChina({ ...feishu, token: '' })).toThrow()
  })

  it('signs QQ URL challenges only, never arbitrary event bodies', async () => {
    const challenge = (plain_token: string) =>
      qqRequest({ op: 13, d: { event_ts: now(), plain_token } })
    expect(await chinaCallback(qq, challenge('challenge'))).toMatchObject({
      handshake: {
        body: { plain_token: 'challenge', signature: expect.stringMatching(/^[a-f0-9]{128}$/) }
      }
    })
    await expect(chinaCallback(qq, challenge(qqRequest().raw.toString()))).rejects.toThrow()
  })

  it('ACKs signed QQ private text and replies to the original message via the user OpenID', async () => {
    const req = qqRequest()
    const action = await command(qq, req)
    expect(action).toMatchObject({ id: 'msg_1', ack: { body: { op: 12, d: 0 } } })
    expect(req.fetch).not.toHaveBeenCalled()
    await action.reply('Ready')
    expect(req.fetch).toHaveBeenLastCalledWith(
      'https://api.bot.qq.com/v2/users/openid/messages',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({ Authorization: 'QQBot temporary' }),
        body: JSON.stringify({ msg_type: 0, content: 'Ready', msg_id: 'msg_1', msg_seq: 1 })
      })
    )
  })

  it('rejects an altered QQ message, stale signature and authentic non-C2C events', async () => {
    const tampered = qqRequest()
    tampered.raw = Buffer.from(tampered.raw.toString().replace('/status', '/cancel'))
    for (const req of [
      tampered,
      qqRequest({}, '1500000000'),
      qqRequest({ t: 'GROUP_AT_MESSAGE_CREATE' })
    ]) {
      await expect(chinaCallback(qq, req)).rejects.toThrow('Invalid bot callback')
    }
  })

  it('accepts only encrypted Feishu URL verification with a matching token', async () => {
    const data = { type: 'url_verification', challenge: 'challenge', token: feishu.token }
    const req = feishuRequest(data)
    req.headers = {}
    expect(await chinaCallback(feishu, req)).toEqual({
      handshake: { body: { challenge: 'challenge' } }
    })
    req.raw = Buffer.from(JSON.stringify(data))
    await expect(chinaCallback(feishu, req)).rejects.toThrow()
    await expect(
      chinaCallback(feishu, feishuRequest({ ...data, token: 'wrong' }))
    ).rejects.toThrow()
  })

  it('decrypts and ACKs signed Feishu user events and replies privately by open_id', async () => {
    const req = feishuRequest()
    const action = await command(feishu, req)
    expect(action).toMatchObject({ id: 'om_1', ack: { body: {} } })
    await action.reply('Ready')
    expect(req.fetch).toHaveBeenLastCalledWith(
      'https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer temp' }),
        body: JSON.stringify({
          receive_id: feishu.ownerId,
          msg_type: 'text',
          content: JSON.stringify({ text: 'Ready' })
        })
      })
    )
  })

  it('rejects missing, invalid and stale Feishu signatures', async () => {
    for (const signature of [undefined, 'invalid']) {
      const req = feishuRequest()
      req.headers['x-lark-signature'] = signature
      await expect(chinaCallback(feishu, req)).rejects.toThrow()
    }
    await expect(chinaCallback(feishu, feishuRequest(undefined, '1500000000'))).rejects.toThrow()
  })

  it('acknowledges pairing material without returning a command on HTTP callbacks', async () => {
    for (const text of ['绑定 012345ABCDEF', ' 绑定  错码']) {
      const req = feishuRequest(undefined, now(), text)
      expect(await chinaCallback(feishu, req)).toEqual({ handshake: { body: {} } })
      expect(req.fetch).not.toHaveBeenCalled()
      const qqReq = qqRequest({
        d: { id: 'msg', content: text, author: { user_openid: qq.ownerId } }
      })
      expect(await chinaCallback(qq, qqReq)).toEqual({ handshake: { body: { op: 12, d: 0 } } })
      expect(qqReq.fetch).not.toHaveBeenCalled()
      const wecomReq = wecomRequest(wecomMessage().replace('/status', text))
      expect(await chinaCallback(wecom, wecomReq)).toEqual({
        handshake: { type: 'text/plain', body: 'success' }
      })
      expect(wecomReq.fetch).not.toHaveBeenCalled()
    }
  })

  it('verifies WeCom echostr and never returns a message as a plaintext challenge', async () => {
    expect(await chinaCallback(wecom, wecomRequest('verify_me', true))).toEqual({
      handshake: { type: 'text/plain', body: 'verify_me' }
    })
    await expect(chinaCallback(wecom, wecomRequest(wecomMessage(), true))).rejects.toThrow()
  })

  it('returns a signed encrypted passive WeCom reply addressed to the sending user', async () => {
    const req = wecomRequest()
    const action = await command(wecom, req)
    expect(action.ack).toBeUndefined()
    const { body, type } = await action.reply('ok 🤖 ]]>')
    expect(type).toBe('application/xml')
    expect(req.fetch).not.toHaveBeenCalled()
    const [, encrypted, signature, timestamp, nonce] = String(body).match(
      /<Encrypt><!\[CDATA\[(.+?)\]\]><\/Encrypt><MsgSignature><!\[CDATA\[(\w+)\]\]><\/MsgSignature><TimeStamp>(\d+)<\/TimeStamp><Nonce><!\[CDATA\[(\w+)\]\]>/
    )!
    expect(signature).toBe(
      createHash('sha1')
        .update([timestamp, nonce, wecom.token, encrypted].sort().join(''))
        .digest('hex')
    )
    const cipher = createDecipheriv(
      'aes-256-cbc',
      wecomKey,
      wecomKey.subarray(0, 16)
    ).setAutoPadding(false)
    const plain = Buffer.concat([cipher.update(encrypted, 'base64'), cipher.final()])
    const end = 20 + plain.readUInt32BE(16)
    expect(plain.toString('utf8', 20, end)).toContain('<ToUserName><![CDATA[alice]]></ToUserName>')
    expect(plain.toString('utf8', 20, end)).toContain('ok 🤖 ]]]]><![CDATA[>')
    expect(plain.subarray(end, -plain.at(-1)!).toString()).toBe('corp123')
  })

  it('rejects tampered WeCom signatures, wrong CorpIDs, duplicate fields and group context', async () => {
    const bad = wecomRequest()
    bad.url.searchParams.set('msg_signature', 'bad')
    for (const req of [
      bad,
      wecomRequest(wecomMessage(), false, 'other'),
      wecomRequest(wecomMessage().replace('</xml>', '<FromUserName>alice</FromUserName></xml>')),
      wecomRequest(wecomMessage().replace('</xml>', '<ChatId>123</ChatId></xml>'))
    ]) {
      await expect(chinaCallback(wecom, req)).rejects.toThrow()
    }
  })

  it('rejects valid requests for a different owner or disabled config on every platform', async () => {
    for (const [config, req] of [
      [qq, qqRequest()],
      [feishu, feishuRequest()],
      [wecom, wecomRequest()]
    ] as const) {
      await expect(chinaCallback({ ...config, ownerId: 'other' }, req)).rejects.toThrow()
      await expect(chinaCallback({ ...config, enabled: false }, req)).rejects.toThrow()
      expect(req.fetch).not.toHaveBeenCalled()
    }
  })
})
