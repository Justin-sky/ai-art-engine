import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  sendPlatform,
  splitPlatformEndpoint,
  validatePlatform
} from '../packages/bots/platforms.mjs'

const message = {
  text: 'Ready @everyone',
  event: 'completed',
  jobId: 'job-1',
  project: 'demo',
  url: 'https://example.org/',
  preview: 'Ready'
}
const feishu = { platform: 'feishu', endpoint: 'https://open.feishu.cn/open-apis/bot/v2/hook/a-b' }
const wecom = {
  platform: 'wecom',
  endpoint: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc'
}
const qq = { platform: 'qq', appId: '123', secret: 'secret', target: 'group:abc' }
const onebot = { platform: 'qq', endpoint: 'http://127.0.0.1:1234/send_group_msg', target: '1234' }
const discord = { platform: 'discord', endpoint: 'https://discord.com/api/webhooks/123/token' }
const telegram = { platform: 'telegram', secret: '1234:abc', target: '-10012345' }
const webhook = { platform: 'webhook', endpoint: 'https://example.org/events', secret: 'bearer' }

function transport(...responses: Response[]) {
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => responses.shift()!)
  const signal = new AbortController().signal
  function sent(index = 0) {
    const [url, options] = fetch.mock.calls[index]
    expect(options.signal).toBe(signal)
    expect(options).toMatchObject({ redirect: 'error', method: 'POST' })
    expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' })
    return { url, headers: options.headers, body: JSON.parse(options.body as string) }
  }
  return { fetch, signal, sent }
}

describe('Bot notification transports', () => {
  it.each([
    [feishu, 'https://open.feishu.cn/open-apis/bot/v2/hook', 'a-b', { code: 0 }],
    [wecom, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send', 'abc', { errcode: 0 }],
    [discord, 'https://discord.com/api/webhooks/123', 'token', { id: 'ok' }]
  ] as const)(
    'separates and recombines $0.platform keys without changing stored data',
    async (legacy, endpoint, key, response) => {
      const split = splitPlatformEndpoint(legacy)
      expect(split).toEqual({ endpoint, key })
      const channel = Object.freeze({ platform: legacy.platform, ...split })
      expect(splitPlatformEndpoint(channel)).toEqual(split)
      const io = transport(Response.json(response), Response.json(response))
      const url = legacy.endpoint + (legacy.platform === 'discord' ? '?wait=true' : '')
      for (let i = 0; i < 2; i++) {
        await sendPlatform(channel, message, io)
        expect(io.sent(i).url).toBe(url)
      }
    }
  )

  it('preserves Feishu signing as a separate credential from the Lark webhook key', async () => {
    const io = transport(Response.json({ code: 0 }))
    const endpoint = 'https://open.larksuite.com/open-apis/bot/v2/hook/'
    await sendPlatform(
      { platform: 'feishu', endpoint, key: 'path-key', secret: 'signing-key' },
      message,
      io
    )
    const { url, body } = io.sent()
    expect(url).toBe(endpoint + 'path-key')
    expect(body.sign).toBe(createHmac('sha256', body.timestamp + '\nsigning-key').digest('base64'))
  })

  it('keeps thread_id on the Discord address when adding the webhook token', async () => {
    const io = transport(Response.json({ id: 'ok' }))
    const endpoint = 'https://discord.com/api/v10/webhooks/123?thread_id=112'
    const config = { platform: 'discord', endpoint, key: 'a.b_c-d' }
    await sendPlatform(config, message, io)
    expect(io.sent().url).toBe(
      'https://discord.com/api/v10/webhooks/123/a.b_c-d?thread_id=112&wait=true'
    )
    expect(
      splitPlatformEndpoint({
        platform: 'discord',
        endpoint: io.sent().url.replace('&wait=true', '')
      })
    ).toEqual({ endpoint, key: config.key })
  })

  it.each([webhook, onebot])(
    'encodes $platform query keys without affecting Bearer authorization',
    async (channel) => {
      const endpoint = channel.endpoint + '?mode=quiet'
      const key = 'A+b /?&token=two#3'
      const io = transport(Response.json({ status: 'ok', retcode: 0 }))
      await sendPlatform({ ...channel, endpoint, key, secret: 'auth-token' }, message, io)
      expect(io.sent().url).toBe(endpoint + '&key=A%2Bb+%2F%3F%26token%3Dtwo%233')
      expect(io.sent().headers).toMatchObject({ Authorization: 'Bearer auth-token' })
      expect(splitPlatformEndpoint({ ...channel, endpoint: io.sent().url })).toEqual({
        endpoint,
        key
      })
    }
  )

  it.each([
    { ...webhook, endpoint: 'https://example.org/opaque-token?other=secret' },
    { ...discord, endpoint: 'https://example.org/api/webhooks/123/token' },
    { ...wecom, endpoint: wecom.endpoint + '&key=second' },
    { ...feishu, endpoint: 'https://invalid host/private' }
  ])('does not split an unrecognized or ambiguous legacy $platform URL', (legacy) => {
    expect(splitPlatformEndpoint(legacy)).toEqual({ endpoint: legacy.endpoint, key: '' })
  })

  it('signs Feishu webhooks with second precision and disables mention markup', async () => {
    const io = transport(Response.json({ code: 0 }), Response.json({ StatusCode: 0 }))
    await sendPlatform({ ...feishu, secret: 'sign-key' }, { text: '<at user_id="all">' }, io)
    const { body } = io.sent()
    expect(body.timestamp).toMatch(/^\d{10}$/)
    expect(body.sign).toBe(
      createHmac('sha256', body.timestamp + '\nsign-key')
        .update('')
        .digest('base64')
    )
    expect(body.content.text).not.toContain('<at')
    await sendPlatform(feishu, message, io)
    expect(io.sent(1).body).toEqual({ msg_type: 'text', content: { text: message.text } })
  })

  it('sends WeCom text within the UTF-8 byte limit', async () => {
    const io = transport(Response.json({ errcode: 0 }))
    await sendPlatform(wecom, { text: '🤖'.repeat(1024) }, io)
    expect(io.sent().body).toEqual({ msgtype: 'text', text: { content: '🤖'.repeat(511) + '…' } })
  })

  it.each([
    ['123', 'channels/123'],
    ['group:AB_cd', 'v2/groups/AB_cd'],
    ['user:abc', 'v2/users/abc']
  ])('exchanges the secret for a QQ token to send to %s', async (target, path) => {
    const io = transport(Response.json({ access_token: 'access' }), Response.json({ id: 'ok' }))
    await sendPlatform({ ...qq, target }, message, io)
    expect(io.sent()).toMatchObject({
      url: 'https://api.bot.qq.com/app/getAppAccessToken',
      body: { appId: '123', clientSecret: 'secret' }
    })
    expect(io.sent(1)).toMatchObject({
      url: 'https://api.bot.qq.com/' + path + '/messages',
      headers: { Authorization: 'QQBot access' }
    })
    expect(io.sent(1).body).toEqual({
      content: message.text,
      ...(target.includes(':') && { msg_type: 0 })
    })
  })

  it('allows a local OneBot HTTP bridge and sends message text with CQ parsing disabled', async () => {
    const io = transport(Response.json({ status: 'ok', retcode: 0 }))
    await sendPlatform({ ...onebot, secret: 'local' }, message, io)
    expect(io.sent()).toMatchObject({
      url: onebot.endpoint,
      headers: { Authorization: 'Bearer local' },
      body: { message: message.text, group_id: 1234, auto_escape: true }
    })
  })

  it('disables Telegram link previews and Discord mentions, waiting for confirmation', async () => {
    const io = transport(Response.json({ ok: true }), Response.json({ id: 'ok' }))
    await sendPlatform(telegram, message, io)
    expect(io.sent()).toMatchObject({
      url: 'https://api.telegram.org/bot1234:abc/sendMessage',
      body: {
        chat_id: telegram.target,
        text: message.text,
        link_preview_options: { is_disabled: true }
      }
    })
    await sendPlatform(discord, message, io)
    expect(io.sent(1)).toMatchObject({
      url: discord.endpoint + '?wait=true',
      body: { content: message.text, allowed_mentions: { parse: [] } }
    })
  })

  it('only sends known fields to an authenticated generic webhook', async () => {
    const io = transport(new Response(null, { status: 204 }))
    await sendPlatform(webhook, { ...message, detail: 'private' }, io)
    expect(io.sent().headers).toMatchObject({ Authorization: 'Bearer bearer' })
    expect(io.sent().body).toEqual(message)
  })

  it.each([
    { ...feishu, endpoint: 'https://open.feishu.cn.invalid/open-apis/bot/v2/hook/token' },
    { ...wecom, endpoint: wecom.endpoint.split('?')[0] },
    { ...discord, endpoint: 'https://discord.com@evil.invalid/api/webhooks/123/token' },
    { ...telegram, secret: '1234:token/redirect' },
    { ...webhook, endpoint: 'http://localhost.invalid' },
    { ...webhook, secret: 'a\r\nb' },
    { ...webhook, endpoint: 'file:///secret' },
    { ...qq, target: 'user:../other' },
    { ...onebot, endpoint: 'http://localhost/get_group_list' },
    { ...onebot, target: '9007199254740992' },
    { ...onebot, endpoint: onebot.endpoint + '?key=original', key: 'duplicate' },
    { ...webhook, endpoint: webhook.endpoint + '?k%65y=original', key: 'duplicate' },
    { ...wecom, key: 'duplicate' },
    { ...feishu, key: 'duplicate' },
    { ...discord, key: 'duplicate' },
    { ...telegram, key: 'unused' },
    { ...qq, key: 'unused' },
    { ...feishu, endpoint: 'https://open.feishu.cn/open-apis/bot/v2/hook', key: '../another' },
    { ...discord, endpoint: 'https://discord.com/api/webhooks/123', key: '..' },
    { ...discord, endpoint: 'https://discord.com/api/webhooks/123', key: 'a%2Fb' },
    { ...discord, endpoint: 'https://discord.com/api/webhooks/123', key: 'x?thread_id=3' },
    { ...wecom, endpoint: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send', key: 'x&key=y' },
    { ...webhook, key: 'a\nb' },
    { ...webhook, key: 5 },
    { platform: 'unknown', endpoint: webhook.endpoint }
  ])('rejects invalid settings for $platform', (config) => {
    expect(() => validatePlatform(config)).toThrow('Invalid bot configuration')
  })

  it.each([
    [feishu, { code: 400, StatusCode: 0 }],
    [wecom, { errcode: 1 }],
    [discord, { code: 500 }],
    [telegram, { ok: false }],
    [onebot, { status: 'failed', retcode: 1 }],
    [qq, { err_code: 1 }]
  ])(
    'rejects business errors from $platform without exposing provider responses',
    async (channel, body) => {
      const io = transport(Response.json({ ...body, message: 'private' }))
      await expect(sendPlatform(channel, message, io)).rejects.toThrow(/^Bot delivery rejected$/)
      expect(io.fetch).toHaveBeenCalledTimes(1)
    }
  )

  it('sanitizes network failures, HTTP and parsing errors, and handles cancellation', async () => {
    const io = transport(new Response('private', { status: 403 }), new Response('private'))
    io.fetch.mockRejectedValueOnce(new Error(telegram.secret))
    await expect(sendPlatform(telegram, message, io)).rejects.toThrow(/^Bot connection failed$/)
    await expect(sendPlatform(telegram, message, io)).rejects.toThrow(/^Bot HTTP 403$/)
    await expect(sendPlatform(telegram, message, io)).rejects.toThrow(/^Bot delivery rejected$/)
    await expect(sendPlatform(qq, message, { ...io, signal: AbortSignal.abort() })).rejects.toThrow(
      /^Bot request aborted$/
    )
    expect(io.fetch).toHaveBeenCalledTimes(3)
  })
})
