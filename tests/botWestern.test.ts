import { generateKeyPairSync, sign } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOT_BIND_PREFIX, type RemoteBot } from '@shared/bots'
import type { BotRequest } from '../src/main/bots/callback'
import { validateWestern, westernCallback } from '../src/main/bots/western'

const send = vi.fn<typeof fetch>()
const now = () => Math.floor(Date.now() / 1000)
const telegram: RemoteBot = {
  enabled: true,
  platform: 'telegram',
  ownerId: '12345678901',
  secret: '123:telegram-token',
  token: 'x'.repeat(32)
}
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const discord: RemoteBot = {
  enabled: true,
  platform: 'discord',
  appId: '8888888888888888888',
  ownerId: '9999999999999999999',
  secret: Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('hex')
}
const webhook: RemoteBot = {
  enabled: true,
  platform: 'webhook',
  ownerId: '',
  secret: 'k'.repeat(32)
}
const message = {
  from: { id: Number(telegram.ownerId), is_bot: false },
  chat: { id: Number(telegram.ownerId), type: 'private' },
  text: ' /help '
}
const interaction = {
  type: 2,
  context: 1,
  id: '1000000000000000001',
  application_id: discord.appId,
  user: { id: discord.ownerId },
  token: 'private-interaction-token',
  data: { type: 1, name: 'studio', options: [{ type: 3, name: 'text', value: '/help' }] }
}

function request(body: object, headers: BotRequest['headers'] = {}): BotRequest {
  return {
    method: 'POST',
    headers,
    raw: Buffer.from(JSON.stringify(body)),
    url: new URL('http://127.0.0.1/'),
    fetch: send
  }
}
function direct(changes: object = {}) {
  return request(
    { update_id: 42, message: { ...message, date: now(), ...changes } },
    { 'x-telegram-bot-api-secret-token': telegram.token }
  )
}
function signed(body: object, time = now()) {
  const req = request(body)
  const timestamp = String(time)
  req.headers['x-signature-timestamp'] = timestamp
  req.headers['x-signature-ed25519'] = sign(
    null,
    Buffer.concat([Buffer.from(timestamp), req.raw]),
    privateKey
  ).toString('hex')
  return req
}
async function receive(config: RemoteBot, req: BotRequest) {
  const callback = await westernCallback(config, req)
  if ('handshake' in callback) throw new Error('Expected a command')
  return callback
}
beforeEach(() => {
  send.mockReset().mockImplementation(async () => Response.json({ ok: true }))
})

describe('Personal bot callbacks', () => {
  it('keeps pairing codes out of ordinary callback command history', async () => {
    const text = BOT_BIND_PREFIX + ' 0123456789AB'
    expect(await westernCallback(telegram, direct({ text }))).toHaveProperty('handshake')
    const data = { ...interaction.data, options: [{ type: 3, name: 'text', value: text }] }
    await expect(westernCallback(discord, signed({ ...interaction, data }))).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects malformed or missing credentials before opening a channel', () => {
    for (const invalid of [
      { ...telegram, ownerId: '-100' },
      { ...telegram, token: 'too-short' },
      { ...telegram, token: undefined },
      { ...telegram, secret: 'x/y' },
      { ...discord, secret: '0123456' },
      { ...discord, appId: 'bad' },
      { ...webhook, secret: 'a'.repeat(31) }
    ])
      expect(() => validateWestern(invalid)).toThrow()
  })

  it('acknowledges Telegram updates and replies only to the configured private chat', async () => {
    const received = await receive(telegram, direct())
    expect(received).toMatchObject({ id: '42', text: '/help', ack: { body: { ok: true } } })
    expect(send).not.toHaveBeenCalled()
    await received.reply('private message')
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://api.telegram.org/bot' + telegram.secret + '/sendMessage')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(JSON.parse(String(init?.body))).toEqual({
      chat_id: telegram.ownerId,
      text: 'private message',
      protect_content: true,
      link_preview_options: { is_disabled: true }
    })
    send.mockResolvedValueOnce(Response.json({ ok: false, description: telegram.secret }))
    await expect(received.reply('reply')).rejects.toThrow(/^Bot reply failed$/)
  })

  it('requires the Telegram header and ignores stale, forwarded, automated, group and third party messages', async () => {
    await expect(westernCallback(telegram, { ...direct(), headers: {} })).rejects.toThrow()
    for (const update of [
      { from: { ...message.from, id: 42 }, chat: { ...message.chat, id: 42 } },
      { from: { ...message.from, is_bot: true } },
      { chat: { ...message.chat, type: 'group' } },
      { chat: { ...message.chat, id: 123 } },
      { forward_origin: {} },
      { via_bot: {} },
      { date: now() - 301 },
      { date: now() + 302 }
    ])
      expect(await westernCallback(telegram, direct(update))).toHaveProperty('handshake')
    expect(send).not.toHaveBeenCalled()
  })

  it('verifies even Discord PING against the exact signed bytes and timestamp', async () => {
    const ping = signed({ type: 1 })
    expect(await westernCallback(discord, ping)).toEqual({ handshake: { body: { type: 1 } } })
    await expect(westernCallback(discord, request({ type: 1 }))).rejects.toThrow()
    ping.raw = Buffer.from('{ "type": 1 }')
    await expect(westernCallback(discord, ping)).rejects.toThrow()
    await expect(westernCallback(discord, signed(interaction, now() - 301))).rejects.toThrow()
  })

  it('defers the owner Discord command and edits the original private reply without mentions', async () => {
    const received = await receive(discord, signed(interaction))
    expect(received).toMatchObject({
      id: interaction.id,
      text: '/help',
      ack: { body: { type: 5, data: { flags: 64 } } }
    })
    expect(send).not.toHaveBeenCalled()
    await received.reply('@everyone')
    const [url, init] = send.mock.calls[0]
    expect(url).toBe(
      'https://discord.com/api/v10/webhooks/' +
        discord.appId +
        '/' +
        interaction.token +
        '/messages/@original'
    )
    expect(init).toMatchObject({ method: 'PATCH', redirect: 'error' })
    expect(JSON.parse(String(init?.body))).toEqual({
      content: '@everyone',
      allowed_mentions: { parse: [] }
    })
    send.mockRejectedValueOnce(new Error(interaction.token))
    await expect(received.reply('reply')).rejects.toThrow(/^Bot reply failed$/)
  })

  it('rejects other signed contexts and malformed slash commands', async () => {
    for (const patch of [
      { user: { id: '1111' } },
      { application_id: '7777' },
      { context: 0 },
      { context: 2 },
      { guild_id: '123' },
      { token: '../other' },
      { data: { ...interaction.data, name: 'other' } },
      { data: { ...interaction.data, options: [] } }
    ])
      await expect(westernCallback(discord, signed({ ...interaction, ...patch }))).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
  })

  it('requires an exact bearer credential and returns webhook replies inline', async () => {
    const body = { id: 'u:1', text: '/list' }
    const req = request(body, { authorization: 'Bearer ' + webhook.secret })
    const received = await receive(webhook, req)
    expect(received).toMatchObject(body)
    expect(received.ack).toBeUndefined()
    expect(await received.reply('done')).toEqual({ body: { text: 'done' } })
    await expect(westernCallback({ ...webhook, enabled: false }, req)).rejects.toThrow()
    await expect(westernCallback(webhook, { ...req, method: 'GET' })).rejects.toThrow()
    await expect(westernCallback(webhook, request(body))).rejects.toThrow()
    await expect(
      westernCallback(webhook, request(body, { authorization: 'Bearer ' + 't'.repeat(32) }))
    ).rejects.toThrow()
    for (const malformed of [
      { id: '' },
      { id: true },
      { text: {} },
      { url: 'https://other.invalid' }
    ]) {
      await expect(
        westernCallback(webhook, request({ ...body, ...malformed }, req.headers))
      ).rejects.toThrow()
    }
    expect(send).not.toHaveBeenCalled()
  })
})
