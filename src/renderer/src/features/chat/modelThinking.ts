import { computed, ref, watch, type ComputedRef } from 'vue'
import type { PiThinkingLevel } from '@shared/piThinking'

export interface ChatModelChoice {
  key: string
  label: string
  providerLabel: string
  levels: PiThinkingLevel[]
}

/** 同名模型在不同网关上可能支持不同档位，按服务商实例和模型的组合键保存。 */
export function useModelThinking(current: ComputedRef<ChatModelChoice | undefined>) {
  const saved = ref<PiThinkingLevel>('auto')
  const level = computed(() => (current.value?.levels.includes(saved.value) ? saved.value : 'auto'))
  const key = computed(() => current.value && 'studio.chat.thinking.' + current.value.key)
  watch(
    key,
    (id) => {
      saved.value = 'auto'
      if (!id) return
      try {
        const value = localStorage.getItem(id) as PiThinkingLevel | null
        if (value && current.value?.levels.includes(value)) saved.value = value
      } catch {
        /* 当前窗口仍可选择强度 */
      }
    },
    { immediate: true, flush: 'sync' }
  )

  function selectLevel(value: PiThinkingLevel): void {
    if (!key.value || !current.value?.levels.includes(value)) return
    saved.value = value
    try {
      if (value === 'auto') localStorage.removeItem(key.value)
      else localStorage.setItem(key.value, value)
    } catch {
      /* 存储不可用时只保留当前选择 */
    }
  }
  return { level, selectLevel }
}
