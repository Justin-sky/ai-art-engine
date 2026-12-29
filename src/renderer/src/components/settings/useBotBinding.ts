import { computed, ref, shallowRef } from 'vue'
import { supportsBotBinding, type BotBindingView, type RemoteBotView } from '@shared/bots'
import type { StudioApi } from '@shared/ipc'
import { copyTextToClipboard } from '../../utils/copyText'
import { botErrorKey, botForSave, remoteFields, type BotDraft } from './botSettings'

type BindingApi = Pick<StudioApi, 'startBotBinding' | 'getBotBinding' | 'cancelBotBinding'>

export function canReuseBotSecret(draft: BotDraft, saved?: RemoteBotView) {
  return (
    supportsBotBinding(draft) &&
    saved?.platform === draft.platform &&
    saved.mode === draft.mode &&
    saved.hasSecret &&
    (!remoteFields(draft).appId || (!!saved.appId && saved.appId === draft.appId?.trim()))
  )
}

// Bindings are scoped to this editor, including when Settings is kept alive.
export function useBotBinding(onBound: () => void, api: BindingApi = window.studio) {
  const session = shallowRef<BotBindingView>()
  const starting = ref(false)
  const cancelling = ref(false)
  const error = ref('')
  const copyStatus = ref<'copy' | 'copied' | 'copyFailed'>('copy')
  const now = ref(0)
  const active = computed(() => starting.value || cancelling.value || !!session.value)
  const remaining = computed(() => {
    const seconds = Math.max(0, Math.ceil(((session.value?.expiresAt ?? 0) - now.value) / 1000))
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  let revision = 0

  function reset() {
    revision++
    clearTimeout(timer)
    session.value = undefined
    starting.value = false
    cancelling.value = false
    error.value = ''
    copyStatus.value = 'copy'
  }

  function dispose() {
    const id = session.value?.id
    reset()
    if (id) void api.cancelBotBinding(id).catch(() => {})
  }

  async function cancel() {
    if (cancelling.value) return
    const id = session.value?.id
    reset()
    if (!id) return
    const version = revision
    cancelling.value = true
    try {
      const result = await api.cancelBotBinding(id)
      if (version !== revision) return
      // The code might have been redeemed just before the user clicked Cancel.
      if (result.status === 'bound') onBound()
    } catch {
      if (version === revision) error.value = 'settings.bots.bind.cancelFailed'
    } finally {
      if (version === revision) cancelling.value = false
    }
  }

  async function copy() {
    const current = session.value
    if (!current?.message || current.status !== 'waiting' || current.expiresAt <= Date.now()) return
    const ok = await copyTextToClipboard(current.message)
    if (current.id === session.value?.id) copyStatus.value = ok ? 'copied' : 'copyFailed'
  }

  async function poll(version: number, start?: BotDraft) {
    try {
      const result = start
        ? await api.startBotBinding(start)
        : await api.getBotBinding(session.value!.id)
      if (version !== revision) {
        // The user may have left the tab before the first IPC returned the ID.
        if (start) void api.cancelBotBinding(result.id).catch(() => {})
        return
      }
      starting.value = false
      if (
        result.status === 'connecting' ||
        result.status === 'waiting' ||
        result.status === 'saving'
      ) {
        now.value = Date.now()
        session.value = result
        timer = setTimeout(() => void poll(version), 1000)
        return
      }
      reset()
      if (result.status === 'bound') onBound()
      else if (result.status !== 'cancelled') error.value = 'settings.bots.bind.' + result.status
    } catch (cause) {
      if (version !== revision) return
      dispose()
      error.value = botErrorKey(cause)
    }
  }

  function start(draft: BotDraft, saved?: RemoteBotView) {
    if (active.value || !supportsBotBinding(draft)) return
    reset()
    const input = botForSave(draft, saved)
    if (
      (remoteFields(input).appId && !input.appId) ||
      (!input.secret && !canReuseBotSecret(input, saved))
    ) {
      error.value = 'settings.bots.bind.credentials'
      return
    }
    if (input.notify && !input.events.length) {
      error.value = 'settings.bots.chooseEvent'
      return
    }
    // The sender of the private message is the only source of identity.
    input.ownerId = ''
    starting.value = true
    return poll(revision, input)
  }

  return { session, active, cancelling, error, copyStatus, remaining, start, copy, cancel, dispose }
}
