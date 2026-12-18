import { computed, shallowRef, watch } from 'vue'
import type { HarnessEvent } from '@shared/ipc'
import { currentTool, type RunActivity } from './runActivity'

export type ToolPreview = Extract<HarnessEvent, { type: 'tool_preview' }>
type Tool = RunActivity['tools'][number]
const MIN_VISIBLE_MS = 1500

/** 即使 start 和 done 落在同一次渲染前，也短暂显示操作。实际事件和任务结束不等待计时器。 */
export function useLiveTool(getTools: () => Tool[], getPreview: () => ToolPreview | undefined) {
  const active = computed(() => currentTool(getTools()))
  const recent = shallowRef<Tool>()
  watch(
    () => {
      if (active.value || getPreview()) return
      const last = getTools().at(-1)
      return last?.state === 'done' ? last : undefined
    },
    (tool, _, onCleanup) => {
      recent.value = undefined
      if (tool?.startedAt === undefined) return
      const age = Date.now() - tool.startedAt
      if (age < 0 || age >= MIN_VISIBLE_MS) return
      recent.value = tool
      const timer = setTimeout(() => {
        recent.value = undefined
      }, MIN_VISIBLE_MS - age)
      onCleanup(() => clearTimeout(timer))
    },
    { immediate: true }
  )
  return computed(() => active.value ?? getPreview() ?? recent.value)
}
