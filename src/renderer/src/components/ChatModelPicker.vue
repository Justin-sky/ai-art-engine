<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { PiThinkingLevel } from '@shared/piThinking'
import type { ChatModelChoice } from '../features/chat/modelThinking'
import type { ExecutionMode } from '../features/chat/rsi'
import { useStudioI18n } from '../composables/useStudioI18n'

const props = defineProps<{
  options: ChatModelChoice[]
  current?: ChatModelChoice
  level: PiThinkingLevel
  execution: ExecutionMode
  canPersist: boolean
  disabled: boolean
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{
  refresh: []
  select: [key: string]
  effort: [level: PiThinkingLevel]
  execution: [mode: ExecutionMode]
  library: []
}>()
const { t } = useStudioI18n()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const adjustable = computed(() => (props.current?.levels.length ?? 0) > 1)
const executions: ExecutionMode[] = ['normal', 'persistent', 'rsi']
const selected = computed(() => (props.canPersist ? props.execution : 'normal'))
const hintId = useId()
const label = (level: PiThinkingLevel) => t('studio.chat.thinkingLevels.' + level)
const title = computed(() => {
  const model = props.current
  if (!model) return t('studio.chat.noModel')
  return [
    model.providerLabel,
    model.label,
    adjustable.value && t('studio.chat.thinkingLevel') + ' ' + label(props.level),
    selected.value === 'persistent' && t('studio.chat.persistentMode'),
    selected.value === 'rsi' && t('studio.chat.rsi.title')
  ]
    .filter(Boolean)
    .join(' · ')
})
function close(): void {
  open.value = false
  trigger.value?.focus()
}
function choose(option: ChatModelChoice): void {
  emit('select', option.key)
  if (option.levels.length <= 1) close()
}
function chooseLevel(level: PiThinkingLevel): void {
  emit('effort', level)
  close()
}
function selectExecution(mode: ExecutionMode): void {
  if (mode === 'rsi') close()
  emit('execution', mode)
}
function showLibrary(): void {
  close()
  emit('library')
}
async function focusSelection(): Promise<void> {
  open.value = true
  await nextTick()
  menu.value?.querySelector<HTMLButtonElement>('.model-item[tabindex="0"]')?.focus()
}
function moveFocus(event: KeyboardEvent): void {
  if (!(event.target instanceof HTMLButtonElement)) return
  const model = event.target.classList.contains('model-item')
  if (!model && !event.target.closest('.effort .levels')) return
  const previous = event.key === (model ? 'ArrowUp' : 'ArrowLeft')
  if (!previous && event.key !== (model ? 'ArrowDown' : 'ArrowRight')) return
  const items = Array.from(
    menu.value?.querySelectorAll<HTMLButtonElement>(
      model ? '.model-item' : '.effort .levels button'
    ) ?? []
  )
  if (!items.length) return
  event.preventDefault()
  const next = items.indexOf(event.target) + (previous ? -1 : 1)
  items[(next + items.length) % items.length]?.focus()
}
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) open.value = false
  }
)
watch(open, async (visible) => {
  if (!visible) return
  emit('refresh')
  await nextTick()
  menu.value?.querySelector('.model-item.active')?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="model-trigger"
    :disabled="disabled || !options.length"
    :aria-label="title"
    :title="title"
    :aria-expanded="open"
    @click.stop="open = !open"
    @keydown.down.prevent="focusSelection"
    @keydown.esc="open && close()"
  >
    <span v-if="selected === 'rsi'" class="rsi-indicator">RSI</span>
    <svg
      v-else-if="selected === 'persistent'"
      class="persistent-indicator"
      viewBox="0 0 20 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      aria-hidden="true"
    >
      <path d="M10 8C8 5 7 4 5 4a4 4 0 0 0 0 8c4 0 6-8 10-8a4 4 0 0 1 0 8c-2 0-3-1-5-4Z" />
    </svg>
    <span class="model-trigger-label">{{ current?.label || t('studio.chat.noModel') }}</span>
    <span v-if="adjustable" class="effort-value">{{ label(level) }}</span>
    <svg
      class="chevron"
      :class="{ rotated: open }"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linejoin="round"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  </button>
  <div
    v-if="open"
    ref="menu"
    class="model-menu"
    @keydown="moveFocus"
    @keydown.esc.stop.prevent="close"
  >
    <div class="caption">{{ t('studio.chat.model') }}</div>
    <div class="choices" role="group" :aria-label="t('studio.chat.model')">
      <button
        v-for="item in options"
        :key="item.key"
        type="button"
        class="model-item"
        :class="{ active: current?.key === item.key }"
        :tabindex="(current ?? options[0])?.key === item.key ? 0 : -1"
        :aria-pressed="current?.key === item.key"
        :title="item.providerLabel + ' · ' + item.label"
        @click.stop="choose(item)"
      >
        <span class="model-name">{{ item.label }}</span>
        <span class="provider">{{ item.providerLabel }}</span>
        <svg
          v-if="current?.key === item.key"
          class="check"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m3 8 3 3 7-7" />
        </svg>
      </button>
    </div>
    <div v-if="adjustable" class="effort" role="group" :aria-label="t('studio.chat.thinkingLevel')">
      <div class="caption">{{ t('studio.chat.thinkingLevel') }}</div>
      <div class="levels">
        <button
          v-for="item in current?.levels"
          :key="item"
          type="button"
          :tabindex="item === level ? 0 : -1"
          :aria-pressed="item === level"
          @click.stop="chooseLevel(item)"
        >
          {{ label(item) }}
        </button>
      </div>
    </div>
    <div v-else class="caption effort">{{ t('studio.chat.thinkingUnavailable') }}</div>
    <div class="persistent" v-if="canPersist">
      <div class="execution-head">
        <span>{{ t('studio.chat.rsi.execution') }}</span>
        <button type="button" class="library-link" @click.stop="showLibrary">
          {{ t('studio.chat.rsi.library') }}
        </button>
      </div>
      <div class="levels execution" role="group" :aria-label="t('studio.chat.rsi.execution')">
        <button
          v-for="option in executions"
          :key="option"
          type="button"
          :data-execution="option"
          :aria-pressed="selected === option"
          :aria-describedby="hintId"
          :title="option === 'rsi' ? t('studio.chat.rsi.title') : undefined"
          @click.stop="selectExecution(option)"
        >
          {{ t('studio.chat.rsi.' + option) }}
          <svg
            v-if="option === 'rsi'"
            width="12"
            height="12"
            viewBox="0 0 16 16"
            stroke="currentColor"
            fill="none"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M2 4h3m3 0h6M2 12h6m3 0h3" />
            <circle cx="6.5" cy="4" r="1.5" />
            <circle cx="9.5" cy="12" r="1.5" />
          </svg>
        </button>
      </div>
      <div :id="hintId" class="persistent-hint">
        {{
          t(
            selected === 'persistent'
              ? 'studio.chat.persistentHint'
              : selected === 'rsi'
                ? 'studio.chat.rsi.hint'
                : 'studio.chat.rsi.normalHint'
          )
        }}
      </div>
    </div>
  </div>
</template>

<style scoped>
button {
  display: flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  color: var(--text);
  border: 0;
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  text-align: left;
}
button:hover:not(:disabled) {
  background: var(--bg-hover);
}
button:focus-visible {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}
button:disabled {
  opacity: 0.6;
  cursor: default;
}
.model-trigger {
  container: model-button / inline-size;
  width: 100%;
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
}
.model-trigger-label,
.provider {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-trigger-label {
  flex: 1;
  min-width: 0;
}
.persistent-indicator {
  width: 16px;
  height: 14px;
  flex: none;
  color: var(--accent-fg);
}
.rsi-indicator {
  flex: none;
  color: var(--accent-fg);
  font-size: 10px;
  font-weight: 700;
}
.effort-value {
  flex: none;
  max-width: 44%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--text-muted);
  border-left: 1px solid var(--border);
  padding-left: 6px;
}
@container model-button (max-width: 128px) {
  :is(.persistent-indicator, .rsi-indicator) ~ .effort-value {
    display: none;
  }
}
.chevron,
.check {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--text-muted);
}
.chevron.rotated {
  transform: rotate(180deg);
}
.check {
  color: var(--accent);
}
.model-menu {
  position: absolute;
  z-index: 32;
  right: 0;
  bottom: calc(100% + 6px);
  display: flex;
  flex-direction: column;
  width: min(100%, 352px);
  max-height: min(440px, 65vh);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 5px;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: 0 8px 28px var(--shadow);
}
.caption {
  padding: 5px 8px 7px;
  font-size: 11px;
  color: var(--text-muted);
}
.choices {
  min-height: 36px;
  overflow: auto;
  overscroll-behavior: contain;
}
.model-item {
  width: 100%;
  padding: 8px;
}
.model-item.active {
  background: var(--bg-elevated);
}
.model-name {
  flex: 1;
  overflow-wrap: anywhere;
}
.provider {
  color: var(--text-muted);
  font-size: 11px;
  max-width: 36%;
}
.model-item:not(.active) .provider {
  margin-right: 19px;
}
.effort,
.persistent {
  flex: none;
  border-top: 1px solid var(--border);
  margin-top: 5px;
  padding-top: 6px;
}
.levels {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
  padding: 0 3px 4px;
}
.levels button {
  flex: 1 0 auto;
  justify-content: center;
  padding: 5px 6px;
  font-size: 11.5px;
  background: var(--bg-elevated);
  color: var(--text-muted);
  border: 1px solid transparent;
}
.levels button[aria-pressed='true'] {
  color: var(--accent-fg);
  background: var(--accent-18);
  border-color: var(--accent-45);
}
.execution-head {
  display: flex;
  align-items: center;
  gap: 4px;
  justify-content: space-between;
  padding: 0 5px 5px 8px;
  font-size: 11px;
  color: var(--text-muted);
}
.library-link {
  color: var(--accent-fg);
  font-size: 11px;
  padding: 3px;
}
.execution button {
  gap: 3px;
  padding-inline: 4px;
}
.persistent-hint {
  padding: 0 8px 5px;
  line-height: 1.45;
  font-size: 11px;
  color: var(--text-muted);
}
</style>
