<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { extractMcpToolStepsFromArgs } from '@shared/mcpToolOperationSummary'
import { sanitizeToolCardText, sanitizeToolCardValue } from '@shared/piToolCard'
import type { ChatMsg } from '../composables/useChatHistory'
import { useStudioI18n } from '../composables/useStudioI18n'
import type { LiveShell } from '../features/chat/toolEvent'
import ChatToolOutput from './ChatToolOutput.vue'

type Tool = Extract<ChatMsg, { kind: 'tool' }>
const props = defineProps<{ tools: Tool[]; liveShells?: ReadonlyMap<string, LiveShell> }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useStudioI18n()
const dialog = ref<HTMLDialogElement>()

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())

function readParams(raw?: string): Record<string, unknown> {
  if (!raw || raw.length > 256_000) return {}
  try {
    const parsed = JSON.parse(raw, sanitizeToolCardValue)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch {
    // 不回显旧记录中未能解析和脱敏的参数。
  }
  return {}
}

function logEntry(tool: Tool, index: number) {
  const args = readParams(tool.args)
  const steps = tool.steps?.length ? tool.steps : extractMcpToolStepsFromArgs(tool.name, args)
  const params = Object.entries(args).map(([key, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value)
    return {
      key: sanitizeToolCardText(key),
      text: text.length > 600 ? text.slice(0, 600) + '…' : text
    }
  })
  return {
    index,
    tool: { ...tool, name: sanitizeToolCardText(tool.name) },
    steps: steps.map(sanitizeToolCardText),
    params
  }
}

const groups = computed(() => {
  type Group = ReturnType<typeof logEntry>[]
  const result: Group[] = []
  const parents = new Map<string, Group>()
  props.tools.forEach((tool, index) => {
    const entry = logEntry(tool, index)
    // 同一轮可能复用调用 ID，匹配最近的父调用。缺失父调用的旧记录独立显示。
    const parent = tool.parentId && parents.get(tool.parentId)
    if (parent) {
      parent.push(entry)
      return
    }
    const group = [entry]
    result.push(group)
    if (tool.id && !tool.parentId) parents.set(tool.id, group)
  })
  return result
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="run-log"
      :aria-label="t('studio.chat.runLog')"
      @click.self="dialog?.close()"
      @keydown.esc.stop
      @close="emit('close')"
    >
      <div class="log-panel">
        <header>
          <h2>{{ t('studio.chat.runLog') }}</h2>
          <span class="count">{{
            t('studio.chat.taskListSummary', {
              done: tools.filter((tool) => tool.state === 'done').length,
              total: tools.length
            })
          }}</span>
          <button
            type="button"
            :aria-label="t('common.close')"
            :title="t('common.close')"
            @click="dialog?.close()"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </header>
        <ol class="records" tabindex="0">
          <li v-for="group in groups" :key="group[0]?.index + ':' + group[0]?.tool.key">
            <div v-for="(entry, i) in group" :key="entry.index" :class="{ child: i > 0 }">
              <div v-if="i === 1" class="count">
                {{
                  t('studio.chat.subagentSteps', {
                    done: group.slice(1).filter((child) => child.tool.state === 'done').length,
                    total: group.length - 1
                  })
                }}
              </div>
              <ChatToolOutput
                :tool="entry.tool"
                :progress="
                  entry.tool.state === 'start'
                    ? liveShells?.get(entry.tool.key)?.progress
                    : undefined
                "
              >
                <ul v-if="entry.steps.length" class="steps">
                  <li v-for="(step, j) in entry.steps" :key="j">
                    {{ step }}
                  </li>
                </ul>
              </ChatToolOutput>
              <details v-if="entry.params.length">
                <summary>{{ t('studio.chat.toolParams') }}</summary>
                <dl>
                  <template v-for="(param, j) in entry.params" :key="j">
                    <dt>{{ param.key }}</dt>
                    <dd dir="auto">
                      {{ param.text }}
                    </dd>
                  </template>
                </dl>
              </details>
            </div>
          </li>
        </ol>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.run-log {
  width: min(680px, 100vw - 24px);
  max-width: none;
  max-height: none;
  padding: 0;
  margin: auto;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-panel);
  box-shadow: 0 12px 48px var(--shadow);
  color: var(--text);
  font: 12px/1.5 var(--font);
  overflow: hidden;
  -webkit-app-region: no-drag;
}
.run-log::backdrop {
  background: var(--overlay, rgb(0 0 0 / 40%));
}
.log-panel {
  display: flex;
  flex-direction: column;
  max-height: min(80vh, 760px);
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px 10px 18px;
  border-bottom: 1px solid var(--border);
}
h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
header button {
  margin-left: auto;
  padding: 6px;
  display: grid;
  border: 0;
  background: transparent;
  color: var(--text-muted);
}
header button:hover,
summary:hover {
  color: var(--text);
  background: var(--bg-hover);
}
.records {
  list-style: none;
  margin: 0;
  padding: 0 clamp(6px, 2vw, 14px);
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}
.records > li {
  padding: 7px 0;
}
.records > li + li {
  border-top: 1px solid var(--border);
}
.count,
details {
  color: var(--text-muted);
  font-size: 11px;
}
.child {
  margin-left: 12px;
  padding-left: 6px;
  border-left: 2px solid var(--border);
}
.child .count {
  padding: 4px 6px;
}
.steps,
details {
  margin: 2px 6px 2px 24px;
}
.steps {
  padding-left: 16px;
  user-select: text;
}
summary {
  width: fit-content;
  cursor: pointer;
  padding: 1px 4px;
  border-radius: 4px;
}
dl {
  display: grid;
  grid-template-columns: fit-content(30%) 1fr;
  gap: 4px 10px;
  padding: 8px;
  margin: 4px 0;
  background: var(--bg-input);
  border-radius: var(--radius);
  user-select: text;
  font-family: var(--mono);
}
dd {
  margin: 0;
  color: var(--text);
  white-space: pre-wrap;
}
</style>
