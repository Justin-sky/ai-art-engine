import type { BotPlatform, RemoteBot } from '@shared/bots'

/** Validate the application independently of the user who will send a private message. */
export function validBotCredentials(bot: RemoteBot) {
  const { platform, appId, secret } = bot
  if (bot.token || bot.aesKey || !/^[!-~]{1,1024}$/.test(secret)) return false
  if (platform === 'telegram' || platform === 'discord') {
    if (appId) return false
    return platform === 'telegram'
      ? /^\d{1,20}:[\w-]{1,256}$/.test(secret)
      : /^[\w.-]{16,256}$/.test(secret)
  }
  if (typeof appId !== 'string') return false
  if (platform === 'qq') return /^\d{1,32}$/.test(appId)
  return (platform === 'feishu' || platform === 'wecom') && /^[\w-]{1,128}$/.test(appId)
}

export function validBotOwner(platform: BotPlatform, id: string) {
  if (typeof id !== 'string') return false
  switch (platform) {
    case 'telegram':
      return /^[1-9]\d{0,19}$/.test(id) && Number.isSafeInteger(Number(id))
    case 'discord':
      return /^[1-9]\d{0,19}$/.test(id)
    case 'wecom':
      return /^[\w@.-]{1,128}$/.test(id)
    case 'qq':
    case 'feishu':
      return /^[\w-]{1,128}$/.test(id)
    default:
      return false
  }
}
