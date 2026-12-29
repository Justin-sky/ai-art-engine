import { readFileSync } from 'node:fs'
import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BOT_BIND_PREFIX,
  botEvents,
  botPlatforms,
  needsBotDestination,
  supportsBotBinding,
  type BotBindingView,
  type BotChannelView,
  type BotMessage,
  type RemoteBotView
} from '@shared/bots'
import {
  botInput,
  botForSave,
  botErrorKey,
  canTestBot,
  changeRemoteMode,
  hasConnection,
  hasRemoteField,
  newBotChannel,
  newRemoteBot,
  remoteFields,
  remoteInput,
  remoteStatus,
  splitBotPaste
} from '@renderer/components/settings/botSettings'
import { useBotBinding } from '@renderer/components/settings/useBotBinding'
import { filterBotMessages } from '@renderer/features/chat/botMessages'
import { botsEn, botsZh } from '@renderer/i18n/locales/bots'

describe('bot connection editor', () => {
  it('offers each platform with translated event names and opt-in notifications', () => {
    for (const platform of botPlatforms) {
      const entry = newBotChannel(platform, platform)
      expect(entry.enabled).toBe(false)
      expect(entry.includePreview).toBe(false)
      expect(entry.events).toEqual(botEvents)
      expect(remoteFields(newRemoteBot(platform))).toBeDefined()
      for (const messages of [botsEn, botsZh]) {
        expect(messages.platform[platform]).toBeTruthy()
        for (const event of entry.events) expect(messages.event[event]).toBeTruthy()
      }
    }
  })

  it('serializes a plain payload and never replaces hidden credentials with blanks', () => {
    const saved = reactive<BotChannelView>({
      ...newBotChannel('feishu', 'Team'),
      hasEndpoint: true,
      hasKey: true,
      hasSecret: true
    })
    const input = botInput(saved)
    expect(structuredClone(input)).toEqual(input)
    expect(input.endpoint).toBe('https://open.feishu.cn/open-apis/bot/v2/hook')
    for (const key of ['key', 'secret', 'hasEndpoint', 'hasKey', 'hasSecret'])
      expect(input).not.toHaveProperty(key)
    expect(botInput({ ...saved, endpoint: undefined })).not.toHaveProperty('endpoint')
    expect(botInput({ ...input, key: '' }).key).toBe('')
    expect(botInput({ ...input, key: '  hook-key ', secret: ' signing-secret ' })).toEqual({
      ...input,
      key: 'hook-key',
      secret: 'signing-secret'
    })
    input.events.length = 0
    input.includePreview = true
    expect(saved.events.length).toBeGreaterThan(0)
    expect(botInput(input).includePreview).toBe(false)
    expect(botInput({ ...input, secret: '' }).secret).toBe('')
    expect(botInput({ ...input, endpoint: '  https://example.org  ' }).endpoint).toBe(
      'https://example.org'
    )
  })

  it('separates pasted keys from visible URLs while keeping other query parameters', () => {
    const hook = newBotChannel('feishu', 'test').endpoint!
    expect(splitBotPaste('feishu', hook + '/abc-123')).toEqual({ endpoint: hook, key: 'abc-123' })
    const wecom = newBotChannel('wecom', 'test').endpoint!
    expect(wecom).toBe('https://qyapi.weixin.qq.com/cgi-bin/webhook/send')
    expect(splitBotPaste('wecom', wecom + '?key=abc-123')).toEqual({
      endpoint: wecom,
      key: 'abc-123'
    })
    const discord = 'https://discord.com/api/webhooks/123'
    expect(splitBotPaste('discord', discord + '/abc.def?thread_id=42')).toEqual({
      endpoint: discord + '?thread_id=42',
      key: 'abc.def'
    })
    for (const platform of ['webhook', 'qq'] as const) {
      expect(
        splitBotPaste(platform, 'https://example.org/send_group_msg?key=abc%2B1&room=2')
      ).toEqual({
        endpoint: 'https://example.org/send_group_msg?room=2',
        key: 'abc+1'
      })
    }
    expect(splitBotPaste('discord', discord)).toBeUndefined()
    expect(splitBotPaste('telegram', 'bot:token')).toBeUndefined()
  })

  it('preserves redacted remote fields and excludes credentials for unrelated platforms', () => {
    const saved = reactive<RemoteBotView>({
      platform: 'wecom',
      appId: 'corp',
      ownerId: 'owner',
      enabled: false,
      hasSecret: false,
      hasToken: true,
      hasAesKey: true
    })
    expect(hasRemoteField(saved, 'token')).toBe(true)
    expect(hasRemoteField(saved, 'secret')).toBe(false)
    const input = remoteInput(saved)
    expect(structuredClone(input)).toEqual({
      platform: 'wecom',
      mode: 'callback',
      appId: 'corp',
      ownerId: 'owner',
      enabled: false,
      notify: false,
      events: [...botEvents],
      includePreview: false
    })
    expect(remoteInput({ ...input, secret: 'unused', token: ' new ', aesKey: '' })).toEqual({
      ...input,
      token: 'new'
    })
    expect(remoteInput({ ...input, platform: 'telegram' })).not.toHaveProperty('appId')
  })

  it('defaults to outbound connections except for the generic webhook and leaves old callbacks intact', () => {
    for (const platform of botPlatforms) {
      const bot = newRemoteBot(platform)
      expect(bot.mode).toBe(platform === 'webhook' ? 'callback' : 'long')
      expect(bot.enabled).toBe(false)
      expect(bot.notify).toBe(false)
      expect(remoteInput({ ...bot, mode: undefined }).mode).toBe('callback')
      if (platform === 'webhook') {
        expect(changeRemoteMode(bot, 'long').mode).toBe('callback')
      } else {
        expect(Object.keys(remoteFields(bot))).toEqual(
          ['telegram', 'discord'].includes(platform)
            ? ['secret', 'ownerId']
            : ['appId', 'secret', 'ownerId']
        )
        for (const messages of [botsZh, botsEn]) expect(messages.longHint[platform]).toBeTruthy()
      }
    }
    expect(remoteFields(newRemoteBot('wecom')).appId).toBe('Bot ID')
    expect(remoteFields(newRemoteBot('discord')).secret).toBe('Bot Token')
  })

  it('drops obsolete fields and credentials on each mode change', () => {
    for (const platform of ['feishu', 'wecom', 'qq', 'telegram', 'discord'] as const) {
      const input = {
        platform,
        enabled: true,
        ownerId: 'owner',
        appId: 'id',
        secret: 'secret',
        token: 'token',
        aesKey: 'aes'
      }
      const long = changeRemoteMode(input, 'long')
      expect(long).toEqual({
        platform,
        mode: 'long',
        enabled: true,
        notify: false,
        events: [...botEvents],
        includePreview: false,
        ownerId: 'owner',
        ...(['qq', 'feishu'].includes(platform) ? { appId: 'id' } : {})
      })
      expect(changeRemoteMode({ ...long, secret: 'token' }, 'callback')).toEqual({
        ...long,
        mode: 'callback'
      })
      const sanitized = remoteInput({ ...input, mode: 'long' })
      expect(sanitized).not.toHaveProperty('token')
      expect(sanitized).not.toHaveProperty('aesKey')
      if (platform === 'telegram' || platform === 'discord')
        expect(sanitized).not.toHaveProperty('appId')
    }
  })

  it('shows connection status without sending it back as configuration', () => {
    const bot: RemoteBotView = {
      ...newRemoteBot('qq'),
      enabled: true,
      hasSecret: true,
      hasToken: false,
      hasAesKey: false
    }
    expect(remoteStatus(bot)).toBe('connecting')
    for (const status of ['connecting', 'connected', 'retrying', 'error'] as const) {
      expect(remoteStatus({ ...bot, status })).toBe(status)
      expect(remoteStatus({ ...bot, status, enabled: false })).toBe('off')
      expect(remoteStatus({ ...bot, status, mode: undefined })).toBe('on')
      expect(remoteInput({ ...bot, status })).not.toHaveProperty('status')
      for (const messages of [botsZh, botsEn]) expect(messages[status]).toBeTruthy()
    }
  })

  it('keeps remote authority independent of notifications on all five native platforms', () => {
    for (const platform of ['feishu', 'wecom', 'qq', 'telegram', 'discord'] as const) {
      for (const enabled of [true, false]) {
        for (const notify of [true, false]) {
          const bot = { ...newRemoteBot(platform), ownerId: 'owner', enabled, notify }
          const saved = structuredClone(botForSave(reactive(bot)))
          expect(saved).toMatchObject({ enabled, notify, ownerId: 'owner' })
          expect(saved).not.toHaveProperty('outbound')
          expect(hasConnection(saved)).toBe(enabled || (notify && platform === 'wecom'))
          const view: RemoteBotView = { ...bot, hasSecret: true, hasToken: false, hasAesKey: false }
          expect(canTestBot(view)).toBe(notify && platform !== 'wecom')
          expect(canTestBot({ ...view, status: 'connected' })).toBe(notify)
          if (notify && !enabled && platform !== 'wecom') expect(remoteStatus(view)).toBe('on')
        }
      }
    }
  })

  it('requires only sending credentials when a callback has no remote access', () => {
    for (const platform of botPlatforms) {
      const bot = changeRemoteMode({ ...newRemoteBot(platform), notify: true }, 'callback')
      const extra = ['wecom', 'discord', 'webhook'].includes(platform)
      expect(needsBotDestination(bot)).toBe(extra)
      expect(remoteFields(bot)).toEqual(extra ? {} : remoteFields(newRemoteBot(platform)))
      expect(Object.keys(remoteFields({ ...bot, enabled: true }))).toHaveLength(
        { feishu: 5, wecom: 4, discord: 3, webhook: 1, qq: 3, telegram: 3 }[platform]
      )
    }
  })

  it('serializes a separate callback destination without revealing or losing its keys', () => {
    const saved: RemoteBotView = {
      platform: 'wecom',
      enabled: true,
      ownerId: 'alice',
      appId: 'corp',
      mode: 'callback',
      hasSecret: false,
      hasToken: true,
      hasAesKey: true,
      notify: true,
      events: ['completed'],
      includePreview: true,
      outbound: {
        ...newBotChannel('wecom', 'Team'),
        hasEndpoint: true,
        hasKey: true,
        hasSecret: false
      }
    }
    const draft = remoteInput(reactive(saved))
    expect(draft.outbound).toMatchObject({
      enabled: true,
      events: ['completed'],
      includePreview: true
    })
    expect(draft.outbound).not.toHaveProperty('hasKey')
    expect(draft.outbound).not.toHaveProperty('key')
    draft.outbound!.key = 'replacement'
    expect(botForSave(draft, saved).outbound?.key).toBe('replacement')
    draft.enabled = draft.notify = false
    draft.events = []
    draft.appId = 'unfinished'
    const disabled = botForSave(draft, saved)
    expect(disabled).toMatchObject({
      enabled: false,
      notify: false,
      appId: 'corp',
      ownerId: 'alice',
      events: ['completed'],
      outbound: { id: saved.outbound!.id, enabled: false, events: ['completed'] }
    })
    expect(disabled.outbound).not.toHaveProperty('key')
    expect(changeRemoteMode(draft, 'long')).not.toHaveProperty('outbound')
    expect(botForSave(draft)).not.toHaveProperty('outbound')
  })

  it('uses a single bot form with two independent switches and a separate optional targets list', () => {
    const panel = readFileSync('src/renderer/src/components/settings/BotChannelsPanel.vue', 'utf8')
    expect(panel).toContain('v-model="draft.enabled"')
    expect(panel).toContain('v-model="draft.notify"')
    expect(panel).not.toContain('switchMode(')
    expect(panel).toContain('settings.bots.extra')
    expect(panel).toContain('window.studio.testBotNotification(platform)')
  })

  it('displays only known localized error codes', () => {
    expect(botErrorKey(new Error('IPC: BOT_LISTEN_FAILED private'))).toBe(
      'settings.bots.errors.BOT_LISTEN_FAILED'
    )
    expect(botErrorKey(new Error('https://example.org/private'))).toBe('settings.bots.errors.other')
  })
})

describe('direct-message binding editor', () => {
  const platforms = ['feishu', 'wecom', 'qq', 'telegram', 'discord'] as const
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function setupBinding(platform: (typeof platforms)[number] = 'feishu') {
    const draft = newRemoteBot(platform)
    if (platform !== 'telegram' && platform !== 'discord') draft.appId = 'app_one'
    draft.secret = 'secret'
    const session = { id: 'test', expiresAt: Date.now() + 300000 }
    const waiting: BotBindingView = {
      ...session,
      status: 'waiting',
      message: BOT_BIND_PREFIX + ' 012345ABCDEF'
    }
    const bound: BotBindingView = { ...session, status: 'bound', ownerId: 'ou_owner' }
    const api = {
      startBotBinding: vi.fn().mockResolvedValue(waiting),
      getBotBinding: vi.fn().mockResolvedValue(waiting),
      cancelBotBinding: vi.fn().mockResolvedValue({ ...session, status: 'cancelled' })
    }
    const completed = vi.fn()
    const clipboard = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('window', { studio: { writeClipboardText: clipboard } })
    return {
      draft,
      api,
      waiting,
      bound,
      completed,
      clipboard,
      binding: useBotBinding(completed, api)
    }
  }

  it('does not offer binding for generic webhooks or HTTP callbacks', async () => {
    const { draft, api, binding } = setupBinding()
    for (const platform of botPlatforms) {
      const callback = { ...draft, platform, mode: 'callback' } as const
      expect(supportsBotBinding(callback)).toBe(false)
      await binding.start(callback)
    }
    await binding.start({ ...draft, platform: 'webhook' })
    expect(api.startBotBinding).not.toHaveBeenCalled()
    expect(binding.active.value).toBe(false)
  })

  it.each(platforms)(
    'links %s with its own credentials, switches and filters and refreshes once',
    async (platform) => {
      const { draft, api, waiting, bound, completed, clipboard, binding } = setupBinding(platform)
      expect(supportsBotBinding(draft)).toBe(true)
      draft.notify = true
      draft.events = ['completed']
      draft.ownerId = 'entered'
      api.startBotBinding.mockResolvedValueOnce({
        ...waiting,
        status: 'connecting',
        message: undefined
      })
      await binding.start(draft)
      expect(api.startBotBinding).toHaveBeenCalledWith({ ...draft, ownerId: '' })
      expect(draft.ownerId).toBe('entered')
      await binding.start(draft)
      expect(api.startBotBinding).toHaveBeenCalledOnce()
      await binding.copy()
      expect(clipboard).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1000)
      expect(binding.remaining.value).toBe('4:59')
      expect(binding.session.value).toEqual(waiting)
      await binding.copy()
      expect(clipboard).toHaveBeenCalledWith(waiting.message)
      expect(binding.copyStatus.value).toBe('copied')
      api.getBotBinding
        .mockResolvedValueOnce({ ...bound, status: 'saving' })
        .mockResolvedValueOnce(bound)
      await vi.advanceTimersByTimeAsync(1000)
      expect(binding.session.value?.status).toBe('saving')
      await vi.advanceTimersByTimeAsync(5000)
      expect(completed).toHaveBeenCalledOnce()
      expect(binding.active.value).toBe(false)
      expect(binding.session.value).toBeUndefined()
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it.each(platforms)(
    'requires the correct %s credentials without requiring a user ID',
    async (platform) => {
      const { draft, api, binding } = setupBinding(platform)
      const saved: RemoteBotView = {
        ...newRemoteBot(platform),
        appId: draft.appId,
        ownerId: 'current',
        hasSecret: true,
        hasToken: false,
        hasAesKey: false
      }
      const redacted = remoteInput(saved)
      if (draft.appId) {
        await binding.start({ ...draft, appId: '' })
        await binding.start({ ...redacted, appId: 'app_other' }, saved)
      }
      await binding.start(redacted)
      await binding.start(redacted, { ...saved, mode: 'callback' })
      await binding.start(redacted, { ...saved, hasSecret: false })
      const other = platform === 'discord' ? 'telegram' : 'discord'
      await binding.start(redacted, { ...saved, platform: other })
      expect(binding.error.value).toBe('settings.bots.bind.credentials')
      await binding.start({ ...draft, notify: true, events: [] })
      expect(binding.error.value).toBe('settings.bots.chooseEvent')
      expect(api.startBotBinding).not.toHaveBeenCalled()
      await binding.start(redacted, saved)
      const [sent] = api.startBotBinding.mock.calls[0]
      expect(sent.ownerId).toBe('')
      expect(sent).not.toHaveProperty('secret')
      expect(sent).not.toHaveProperty('hasSecret')
      await binding.cancel()
      expect(api.cancelBotBinding).toHaveBeenCalledWith('test')
      expect(vi.getTimerCount()).toBe(0)
    }
  )

  it('discards a late start response after the editor has been deactivated', async () => {
    const { draft, api, waiting, binding } = setupBinding()
    const pending = Promise.withResolvers<BotBindingView>()
    api.startBotBinding.mockReturnValueOnce(pending.promise)
    const start = binding.start(draft)
    binding.dispose()
    pending.resolve(waiting)
    await start
    expect(api.cancelBotBinding).toHaveBeenCalledWith(waiting.id)
    expect(binding.active.value).toBe(false)
    expect(binding.session.value).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the old message and copy status when leaving and reopening a kept-alive editor', async () => {
    const { draft, api, waiting, binding } = setupBinding()
    await binding.start(draft)
    await binding.copy()
    const cancelled = binding.cancel()
    expect(binding.session.value).toBeUndefined()
    expect(binding.copyStatus.value).toBe('copy')
    expect(vi.getTimerCount()).toBe(0)
    await cancelled
    expect(binding.active.value).toBe(false)
    const next = { ...waiting, id: 'new', message: BOT_BIND_PREFIX + ' AABBCC112233' }
    api.startBotBinding.mockResolvedValueOnce(next)
    await binding.start(draft)
    expect(binding.session.value).toEqual(next)
    binding.dispose()
    expect(api.cancelBotBinding).toHaveBeenLastCalledWith(next.id)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores obsolete polls and refreshes if the bot had already saved before cancellation', async () => {
    const { draft, api, waiting, bound, completed, binding } = setupBinding()
    const late = Promise.withResolvers<BotBindingView>()
    api.getBotBinding.mockReturnValueOnce(late.promise)
    await binding.start(draft)
    await vi.advanceTimersByTimeAsync(1000)
    await binding.cancel()
    api.startBotBinding.mockResolvedValueOnce({ ...waiting, id: 'new' })
    await binding.start(draft)
    late.resolve(bound)
    await vi.advanceTimersByTimeAsync(0)
    expect(binding.session.value?.id).toBe('new')
    expect(completed).not.toHaveBeenCalled()
    api.cancelBotBinding.mockResolvedValueOnce({ ...bound, id: 'new' })
    await binding.cancel()
    expect(completed).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['error', 'expired'])('clears the code after %s and supports retry', async (status) => {
    const { draft, api, waiting, binding } = setupBinding()
    api.getBotBinding.mockResolvedValueOnce({ ...waiting, status })
    await binding.start(draft)
    await vi.advanceTimersByTimeAsync(1000)
    expect(binding.error.value).toBe('settings.bots.bind.' + status)
    expect(binding.session.value).toBeUndefined()
    await binding.start(draft)
    expect(binding.error.value).toBe('')
    api.getBotBinding.mockRejectedValueOnce(new Error('sensitive'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(binding.error.value).toBe('settings.bots.errors.other')
    expect(api.cancelBotBinding).toHaveBeenCalledWith(waiting.id)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('bot message center', () => {
  const base = { platform: 'telegram', createdAt: 10, channel: 'Team' } as const
  const messages: BotMessage[] = [
    { ...base, id: '3', kind: 'reply', status: 'sent', direction: 'out', text: 'Success' },
    { ...base, id: '2', kind: 'command', status: 'received', direction: 'in', text: '/status' },
    {
      ...base,
      id: '1',
      platform: 'qq',
      kind: 'notification',
      status: 'failed',
      direction: 'out',
      text: 'Alert'
    }
  ]
  it('combines platform, channel, direction, failure and case-insensitive search without reordering', () => {
    expect(filterBotMessages(messages, 'all', 'all', '')).toEqual(messages)
    expect(filterBotMessages(messages, 'telegram', 'out', ' SUCC ')).toEqual([messages[0]])
    expect(filterBotMessages(messages, 'telegram', 'in', 'teaM')).toEqual([messages[1]])
    expect(filterBotMessages(messages, 'all', 'failed', '')).toEqual([messages[2]])
    expect(filterBotMessages(messages, 'qq', 'in', '')).toEqual([])
  })
  it('links the chat sidebar and message center to the bot settings tab', () => {
    const read = (path: string) => readFileSync('src/renderer/src/' + path, 'utf8')
    const chat = read('components/ChatPanel.vue')
    expect(chat).toMatch(/automationsNav[\s\S]{0,600}botMessagesOpen = true/)
    expect(chat).toContain('<BotMessageCenter')
    expect(read('components/BotMessageCenter.vue')).toContain("openSettingsPanel('bots')")
    expect(read('views/SettingsView.vue')).toMatch(/SETTINGS_TAB_QUERY_VALUES[\s\S]{0,120}'bots'/)
  })
})
