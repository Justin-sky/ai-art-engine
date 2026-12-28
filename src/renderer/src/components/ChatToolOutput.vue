<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { ShellProgress } from '@shared/ipc'
import { formatMcpToolDisplayName, stripMcpToolPrefix } from '@shared/mcpToolOperationSummary'
import { sanitizeToolCardText } from '@shared/piToolCard'
import type { ChatMsg } from '../composables/useChatHistory'
import { useStudioI18n } from '../composables/useStudioI18n'
import { shellCommandLabel } from '@shared/shellCommandLabel'
import { shellFailureLabel } from '../features/chat/toolAction'
import { describeToolCall, parseToolArgs } from '../features/chat/toolOutput'
import { copyTextToClipboard } from '../utils/copyText'
import ChatCopyIcon from './ChatCopyIcon.vue'
import ChatShellProgress from './ChatShellProgress.vue'

const props = defineProps<{ tool: Extract<ChatMsg, { kind: 'tool' }>; progress?: ShellProgress }>()
const { t, locale } = useStudioI18n()
const expanded = ref(false)
const copied = ref(false)
const info = computed(() => describeToolCall(props.tool))
const name = computed(() => stripMcpToolPrefix(props.tool.name))
const action = computed(() => {
  if (props.tool.id?.startsWith('rsi:') && ['edit', 'write'].includes(name.value))
    return t('studio.chat.rsi.candidateEdit')
  if (info.value.target && ['read', 'write', 'edit', 'search', 'bash'].includes(name.value)) {
    return t(`studio.chat.toolAction.${name.value}`)
  }
  return formatMcpToolDisplayName(props.tool.name, /^en/i.test(locale.value))
})
const stateLabel = computed(() => {
  if (props.tool.shellTermination) return t('studio.chat.runAction.' + props.tool.shellTermination)
  const failure = name.value === 'bash' && shellFailureLabel(props.tool, /^en/i.test(locale.value))
  if (failure) return failure
  return t(
    props.tool.state === 'start'
      ? 'studio.chat.toolRunning'
      : props.tool.state === 'error'
        ? 'studio.chat.toolFailed'
        : 'studio.chat.toolDone'
  )
})
const target = computed(() => {
  if (name.value === 'bash') {
    const { command } = parseToolArgs(props.tool.args)
    if (typeof command === 'string')
      return shellCommandLabel(command) || t('studio.chat.runAction.shellCommand')
  }
  const path = info.value.target
  if (['read', 'edit', 'write', 'str_replace_editor'].includes(name.value)) {
    return path.split(/[\\/]/).filter(Boolean).pop() || path
  }
  return path
})
const failed = computed(() => props.tool.state === 'error')
const changes = computed(() => (failed.value ? undefined : info.value.diff))
const output = computed(() => info.value.output || sanitizeToolCardText(props.tool.detail ?? ''))
const preview = computed(() => (failed.value ? output.value : info.value.preview))
const expandable = computed(() => !!(info.value.target || changes.value || output.value))
let copiedTimer: number | undefined
async function copyOutput(): Promise<void> {
  const diff = changes.value
  const text = diff
    ? [
        diff.removed && '- ' + diff.removed.replaceAll('\n', '\n- '),
        diff.added && '+ ' + diff.added.replaceAll('\n', '\n+ ')
      ]
        .filter(Boolean)
        .join('\n')
    : output.value || info.value.target
  if (!(await copyTextToClipboard(text))) return
  copied.value = true
  window.clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => {
    copied.value = false
  }, 1500)
}
onBeforeUnmount(() => window.clearTimeout(copiedTimer))
</script>

<template>
  <div class="tool-call" :class="[tool.state, { expanded }]">
    <button
      type="button"
      class="tool-summary"
      :aria-expanded="expandable ? expanded : undefined"
      :disabled="!expandable"
      :title="
        [tool.name, name === 'bash' ? target : info.target, stateLabel].filter(Boolean).join(' · ')
      "
      @click="expanded = !expanded"
    >
      <span class="tool-line">
        <svg
          class="state-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path v-if="tool.state === 'done'" d="m3 8 3.2 3.2L13 4.5" />
          <path v-else-if="failed" d="M4 4l8 8M12 4l-8 8" />
          <path v-else d="M8 2a6 6 0 1 1-6 6" />
        </svg>
        <span class="action" :class="{ solo: !target }">{{ action }}</span>
        <span v-if="target" class="target" :class="{ command: name === 'bash' }" dir="auto">{{
          target
        }}</span>
        <span v-if="changes && tool.state === 'done'" class="stats">
          <span v-if="changes.additions" class="added">+{{ changes.additions }}</span>
          <span v-if="changes.deletions" class="removed">−{{ changes.deletions }}</span>
        </span>
        <span v-if="tool.state !== 'done'" class="state-label">{{ stateLabel }}</span>
        <svg
          v-if="expandable"
          class="chevron"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
      </span>
      <span v-if="!expanded && preview" class="preview" dir="auto">{{ preview }}</span>
    </button>
    <ChatShellProgress v-if="progress" :progress="progress" />
    <slot />
    <div v-if="expanded && expandable" class="tool-body">
      <div class="output-head">
        <span>{{
          info.target || t(changes ? 'studio.chat.toolChanges' : 'studio.chat.toolOutput')
        }}</span>
        <ChatCopyIcon class="copy" :copied="copied" @copy="copyOutput" />
      </div>
      <div v-if="output || changes" class="output-scroll" tabindex="0">
        <template v-if="changes">
          <pre v-if="changes.removed" class="diff removed">{{ changes.removed }}</pre>
          <pre v-if="changes.added" class="diff added">{{ changes.added }}</pre>
        </template>
        <pre v-if="output">{{ output }}</pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tool-call {
  min-width: 0;
  width: 100%;
  font-size: 12px;
  color: var(--text-muted);
  --state-color: var(--success);
}
.tool-call.start {
  --state-color: var(--accent);
}
.tool-call.error {
  --state-color: var(--danger);
}
.tool-summary {
  display: block;
  width: 100%;
  padding: 5px 6px;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  border: 0;
  border-radius: 6px;
}
.tool-summary:enabled {
  cursor: pointer;
}
.tool-summary:enabled:hover,
.expanded .tool-summary {
  background: var(--bg-elevated);
}
.tool-summary:focus-visible,
.copy:focus-visible {
  outline: 1px solid var(--accent);
}
.tool-line,
.stats,
.output-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tool-line {
  line-height: 18px;
}
.state-icon,
.chevron {
  width: 14px;
  height: 14px;
  flex: none;
}
.state-icon,
.state-label {
  color: var(--state-color);
}
.state-label {
  font-size: 11px;
  flex: 0 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}
.start .state-icon {
  animation: rotate 1s linear infinite;
}
@keyframes rotate {
  to {
    transform: rotate(360deg);
  }
}
.action,
.target,
.preview {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.action {
  flex: 0 0 auto;
  max-width: 45%;
}
.action.solo,
.target {
  flex: 1;
  max-width: none;
  color: var(--text);
  font-weight: 500;
}
.command,
.stats,
.preview,
.tool-body {
  font: 11px/1.5 var(--mono);
}
.stats {
  flex: none;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}
.added {
  color: var(--success);
}
.removed {
  color: var(--danger);
}
.preview {
  display: block;
  margin: 2px 18px 0 20px;
}
.error .preview {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  color: var(--danger);
}
.expanded .chevron {
  transform: rotate(90deg);
}
.tool-body {
  margin: 4px 0 2px 18px;
  border: 1px solid var(--border);
  background: var(--bg-input);
  border-radius: 6px;
  overflow: hidden;
  user-select: text;
  overflow-wrap: anywhere;
}
.output-head {
  padding: 4px 7px;
  justify-content: space-between;
  background: var(--bg-elevated);
}
.copy {
  flex: none;
  display: grid;
  place-items: center;
  background: transparent;
  color: var(--text-muted);
  border: 0;
  cursor: pointer;
  padding: 3px;
}
.copy:hover {
  color: var(--text);
}
.copy.done {
  color: var(--success);
}
.output-scroll {
  max-height: min(32vh, 300px);
  overflow: auto;
  overscroll-behavior: contain;
}
pre {
  margin: 0;
  padding: 7px 8px;
  font: inherit;
  white-space: pre-wrap;
  color: var(--text);
  tab-size: 2;
}
.diff {
  padding-left: 22px;
  position: relative;
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.diff::before {
  position: absolute;
  left: 7px;
  content: '+';
}
.diff.removed::before {
  content: '−';
}
</style>
