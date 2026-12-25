import { computed, shallowRef, watch } from 'vue'
import type { HarnessEvent, ShellProgress } from '@shared/ipc'
import { currentTool, runDuration, type RunActivity } from './runActivity'

export type ToolPreview = Extract<HarnessEvent, { type: 'tool_preview' }>
type Tool = RunActivity['tools'][number]
const MIN_VISIBLE_MS = 1500
export function lastSettledTool(tools: Tool[]): Tool | undefined {
  let latest: Tool | undefined
  for (const tool of tools) {
    if (tool.state === 'start') continue
    if (!latest || (tool.finishedAt ?? 0) >= (latest.finishedAt ?? 0)) latest = tool
  }
  return latest
}

function clock(ms: number): string {
  const { minutes, seconds } = runDuration(ms)
  return minutes + ':' + seconds
}

/** Use the process start, not the turn start or the time the user switched tabs. */
export function shellClock(progress: ShellProgress, now: number) {
  const age = Math.max(0, now - progress.startedAt)
  const remaining = progress.timeoutMs - age
  const idle = now - (progress.lastOutputAt ?? progress.startedAt)
  return {
    elapsed: clock(age),
    remaining: remaining > 0 ? clock(Math.ceil(remaining / 1000) * 1000) : undefined,
    idle: progress.outputChars > 0 && idle >= 10_000 ? clock(idle) : undefined,
    quiet: idle >= 30_000
  }
}

/** 即使 start 和 done 落在同一次渲染前，也短暂显示操作。实际事件和任务结束不等待计时器。 */
export function useLiveTool(getTools: () => Tool[], getPreview: () => ToolPreview | undefined) {
  const active = computed(() => currentTool(getTools()))
  const recent = shallowRef<Tool>()
  watch(
    () => {
      if (active.value || getPreview()) return
      const last = lastSettledTool(getTools())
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
