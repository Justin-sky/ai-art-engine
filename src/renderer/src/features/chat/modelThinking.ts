import { computed, watch, type Ref } from 'vue'
import type { HarnessRunInput } from '@shared/ipc'
import type { PiThinkingLevel } from '@shared/piThinking'
import type { ChatSession } from '../../composables/useChatHistory'

export interface ChatModelChoice {
  key: string
  providerId: string
  id: string
  label: string
  providerLabel: string
  levels: PiThinkingLevel[]
}

export type ChatRunModel = Pick<HarnessRunInput, 'providerId' | 'model' | 'thinkingLevel'>

// Older versions stored a shared model and per-provider effort. Only read these
// as migration defaults. Changing them would also change untouched conversations.
function legacyPreference(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function useSessionModels<T extends ChatModelChoice>(
  active: Readonly<Ref<ChatSession | null>>,
  options: Readonly<Ref<T[]>>,
  defaultKey: Readonly<Ref<string>>,
  persist: () => void
) {
  const legacyKey = legacyPreference('studio.chat.model')
  const byKey = computed(() => new Map(options.value.map((model) => [model.key, model])))

  function resolve(session: ChatSession | null, override?: string) {
    const models = byKey.value
    const source = session?.contextSource
    const previous =
      source?.providerId && source.requestedModelId
        ? source.providerId + '::' + source.requestedModelId
        : ''
    const model =
      models.get(override || '') ??
      models.get(session?.modelKey || previous) ??
      models.get(legacyKey || '') ??
      models.get(defaultKey.value) ??
      options.value[0]
    const saved =
      model &&
      (session?.thinkingLevels?.[model.key] ??
        legacyPreference('studio.chat.thinking.' + model.key))
    const level = model?.levels.find((value) => value === saved) ?? 'auto'
    return { model, level }
  }

  const current = computed(() => resolve(active.value))
  const currentModel = computed(() => current.value.model)
  const thinkingLevel = computed(() => current.value.level)

  // Pin the first available default. A refresh may temporarily remove a model,
  // so never overwrite an existing selection with its fallback.
  watch(
    [active, currentModel],
    ([session, model]) => {
      if (session && !session.modelKey && model) {
        session.modelKey = model.key
        persist()
      }
    },
    { immediate: true }
  )

  function selectModel(key: string): void {
    const session = active.value
    if (!session || session.modelKey === key || !byKey.value.has(key)) return
    session.modelKey = key
    persist()
  }

  function selectLevel(value: PiThinkingLevel): void {
    const session = active.value
    const model = currentModel.value
    if (!session || !model?.levels.includes(value)) return
    session.modelKey = model.key
    session.thinkingLevels = { ...session.thinkingLevels, [model.key]: value }
    persist()
  }

  function modelForRun(session: ChatSession | null, override?: string): ChatRunModel {
    const { model, level } = resolve(session, override)
    if (!model) return {}
    return {
      providerId: model.providerId,
      model: model.id.trim(),
      ...(level !== 'auto' ? { thinkingLevel: level } : {})
    }
  }

  return { currentModel, thinkingLevel, selectModel, selectLevel, modelForRun }
}
