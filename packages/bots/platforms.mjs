import { createHmac } from 'node:crypto'

function check(valid) {
  if (!valid) throw new Error('Invalid bot configuration')
}

function endpointUrl(endpoint) {
  // Never propagate a URL parsing error. Both the path and query can contain tokens.
  check(
    typeof endpoint === 'string' &&
      endpoint.length <= 4096 &&
      /^https?:\/\//.test(endpoint) &&
      !/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(endpoint.split('?')[0]) &&
      !/[\s\p{Cc}#\\]/u.test(endpoint) &&
      URL.canParse(endpoint)
  )
  const url = new URL(endpoint)
  check(!url.username && !url.password)
  check(url.protocol === 'https:' || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  return url
}

const validKey = (value) =>
  typeof value === 'string' &&
  value.length <= 4096 &&
  value.trim() === value &&
  !/[\p{Cc}\p{Cs}]/u.test(value)

// Accept a migrated address + key or a legacy complete URL. Never combine both.
function platformUrl({ platform, endpoint, key = '' }) {
  const url = endpointUrl(endpoint)
  const keys = Array.from(url.searchParams.keys()).filter((name) => name.toLowerCase() === 'key')
  check(keys.length <= 1 && !(keys.length && key))
  if (platform === 'feishu' || platform === 'discord') {
    check(!keys.length)
    if (key) {
      check(/^[\w.-]+$/.test(key) && key !== '.' && key !== '..')
      url.pathname = url.pathname.replace(/\/$/, '') + '/' + key
    }
  } else if (key) {
    url.searchParams.set('key', key)
  }
  if (platform === 'feishu') {
    check(['https://open.feishu.cn', 'https://open.larksuite.com'].includes(url.origin))
    check(/^\/open-apis\/bot\/v2\/hook\/[\w-]+$/.test(url.pathname))
  } else if (platform === 'wecom') {
    check(url.origin === 'https://qyapi.weixin.qq.com' && url.pathname === '/cgi-bin/webhook/send')
    check(url.searchParams.has('key') && /^[\w-]+$/.test(url.searchParams.get('key')))
  } else if (platform === 'discord') {
    check(/^https:\/\/(?:(?:canary|ptb)\.)?discord\.com$/.test(url.origin))
    check(/^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w.-]+$/.test(url.pathname))
  } else if (platform === 'qq') {
    check(/\/send_group_msg\/?$/.test(url.pathname))
  } else check(platform === 'webhook')
  return url
}

// Migration runs only in the main process. Unknown addresses may still be private.
export function splitPlatformEndpoint({ platform, endpoint = '', key = '' }) {
  if (!endpoint || key) return { endpoint, key }
  try {
    const url = platformUrl({ platform, endpoint })
    if (platform === 'feishu' || platform === 'discord') {
      const index = url.pathname.lastIndexOf('/')
      const token = url.pathname.slice(index + 1)
      url.pathname = url.pathname.slice(0, index)
      return { endpoint: url.href, key: token }
    }
    const token = url.searchParams.get('key')
    if (token && validKey(token)) {
      url.searchParams.delete('key')
      return { endpoint: url.href, key: token }
    }
  } catch {
    // A malformed legacy value must not be rewritten or partially exposed.
  }
  return { endpoint, key }
}

function destination(channel) {
  check(channel && typeof channel === 'object')
  const { platform, endpoint, key = '', secret = '', target = '', appId = '' } = channel
  check(validKey(key))
  check(typeof secret === 'string' && /^[!-~]{0,2048}$/.test(secret))
  check(typeof target === 'string' && typeof appId === 'string')
  if (platform === 'telegram') {
    check(!key && !appId && !endpoint && /^\d{1,20}:[\w-]+$/.test(secret))
    check(/^(?:-?[1-9]\d{0,19}|@[a-zA-Z0-9_]{1,32})$/.test(target))
    return
  }
  if (platform === 'qq' && !endpoint) {
    check(!key && /^\d{1,32}$/.test(appId) && secret)
    check(/^(?:[1-9]\d{0,31}|(?:user|group):[\w-]{1,128})$/.test(target))
    return
  }
  check(!appId)
  if (platform === 'qq')
    check(/^[1-9]\d{0,15}$/.test(target) && Number.isSafeInteger(Number(target)))
  else check(!target)
  if (platform === 'discord' || platform === 'wecom') check(!secret)
  const url = platformUrl(channel)
  return key ? url.href : endpoint
}

export function validatePlatform(channel) {
  destination(channel)
}

function accepted(ok) {
  if (!ok) throw new Error('Bot delivery rejected')
}

async function sendQQ(post, { appId, secret, target }, text) {
  const base = 'https://api.bot.qq.com'
  const auth = await post(base + '/app/getAppAccessToken', { appId, clientSecret: secret })
  accepted(typeof auth.access_token === 'string' && /^[!-~]{1,4096}$/.test(auth.access_token))
  const [kind, openId] = target.split(':')
  const path = openId ? '/v2/' + kind + 's/' + openId : '/channels/' + target
  const result = await post(
    base + path + '/messages',
    { content: text.replaceAll('<', '＜'), ...(openId && { msg_type: 0 }) },
    'QQBot ' + auth.access_token
  )
  accepted(result.id && !result.code && !result.err_code)
}

// WeCom accepts at most 2048 UTF-8 bytes. Keep whole code points when shortening a preview.
function wecomText(text) {
  if (Buffer.byteLength(text) <= 2048) return text
  let room = 2048 - Buffer.byteLength('…')
  let end = 0
  for (const char of text) {
    room -= Buffer.byteLength(char)
    if (room < 0) break
    end += char.length
  }
  return text.slice(0, end) + '…'
}

export async function sendPlatform(
  channel,
  { text, event, jobId, project, url, preview },
  { fetch: request = globalThis.fetch, signal = AbortSignal.timeout(10000) } = {}
) {
  const endpoint = destination(channel)
  const { platform, secret, target } = channel
  const bearer = secret ? 'Bearer ' + secret : undefined
  async function post(address, body, authorization) {
    let response
    try {
      signal.throwIfAborted()
      response = await request(address, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authorization && { Authorization: authorization })
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal
      })
    } catch {
      throw new Error(signal.aborted ? 'Bot request aborted' : 'Bot connection failed')
    }
    if (!response.ok || platform === 'webhook') {
      await response.body?.cancel().catch(() => {})
      if (!response.ok) throw new Error('Bot HTTP ' + response.status)
      return
    }
    try {
      const data = await response.json()
      if (data && typeof data === 'object') return data
    } catch {
      // A provider may echo private credentials in the response or parser error.
    }
    throw new Error(signal.aborted ? 'Bot request aborted' : 'Bot delivery rejected')
  }

  switch (platform) {
    case 'feishu': {
      const body = { msg_type: 'text', content: { text: text.replaceAll('<', '＜') } }
      if (secret) {
        body.timestamp = String(Math.floor(Date.now() / 1000))
        body.sign = createHmac('sha256', body.timestamp + '\n' + secret).digest('base64')
      }
      const data = await post(endpoint, body)
      accepted((data.code ?? data.StatusCode) === 0)
      break
    }
    case 'wecom': {
      const data = await post(endpoint, { msgtype: 'text', text: { content: wecomText(text) } })
      accepted(data.errcode === 0)
      break
    }
    case 'qq': {
      if (!endpoint) return sendQQ(post, channel, text)
      const data = await post(
        endpoint,
        { group_id: Number(target), message: text, auto_escape: true },
        bearer
      )
      accepted(data.status === 'ok' && data.retcode === 0)
      break
    }
    case 'telegram': {
      const data = await post('https://api.telegram.org/bot' + secret + '/sendMessage', {
        chat_id: target,
        text,
        link_preview_options: { is_disabled: true }
      })
      accepted(data.ok === true)
      break
    }
    case 'discord': {
      const hook = new URL(endpoint)
      // With wait=false Discord may return 204 even if the message wasn't saved.
      hook.searchParams.set('wait', 'true')
      const data = await post(hook.href, { content: text, allowed_mentions: { parse: [] } })
      accepted(data.id && !data.code)
      break
    }
    case 'webhook':
      await post(endpoint, { text, event, jobId, project, url, preview }, bearer)
  }
}
