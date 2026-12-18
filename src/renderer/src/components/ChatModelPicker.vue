<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { PiThinkingLevel } from '@shared/piThinking'
import type { ChatModelChoice } from '../features/chat/modelThinking'
import { useStudioI18n } from '../composables/useStudioI18n'

const props = defineProps<{
  options: ChatModelChoice[]
  current?: ChatModelChoice
  level: PiThinkingLevel
  persistent: boolean
  canPersist: boolean
  disabled: boolean
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{
  refresh: []
  select: [key: string]
  effort: [level: PiThinkingLevel]
  persistent: [enabled: boolean]
}>()
const { t } = useStudioI18n()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const adjustable = computed(() => (props.current?.levels.length ?? 0) > 1)
const persistentOn = computed(() => props.canPersist && props.persistent)
const hintId = useId()
const label = (level: PiThinkingLevel) => t('studio.chat.thinkingLevels.' + level)
const title = computed(() => {
  const model = props.current
  if (!model) return t('studio.chat.noModel')
  return [
    model.providerLabel,
    model.label,
    adjustable.value && t('studio.chat.thinkingLevel') + ' ' + label(props.level),
    persistentOn.value && t('studio.chat.persistentMode')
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
async function focusSelection(): Promise<void> {
  open.value = true
  await nextTick()
  menu.value?.querySelector<HTMLButtonElement>('.model-item[tabindex="0"]')?.focus()
}
function moveFocus(event: KeyboardEvent): void {
  if (!(event.target instanceof HTMLButtonElement)) return
  const model = event.target.classList.contains('model-item')
  if (!model && !event.target.closest('.levels')) return
  const previous = event.key === (model ? 'ArrowUp' : 'ArrowLeft')
  if (!previous && event.key !== (model ? 'ArrowDown' : 'ArrowRight')) return
  const items = Array.from(
    menu.value?.querySelectorAll<HTMLButtonElement>(model ? '.model-item' : '.levels button') ?? []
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
    <svg
      v-if="persistentOn"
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
    <div class="persistent">
      <button
        class="persistent-switch"
        type="button"
        role="switch"
        :aria-checked="persistentOn"
        :aria-describedby="hintId"
        :disabled="!canPersist"
        @click.stop="emit('persistent', !persistent)"
      >
        {{ t('studio.chat.persistentMode') }}
        <span class="switch-track" aria-hidden="true" />
      </button>
      <div :id="hintId" class="persistent-hint">
        {{ t(canPersist ? 'studio.chat.persistentHint' : 'studio.chat.persistentCraftOnly') }}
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
  .persistent-indicator ~ .effort-value {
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
.persistent-switch {
  width: 100%;
  justify-content: space-between;
  padding: 5px 8px;
  font-weight: 500;
}
.persistent-hint {
  padding: 0 8px 5px;
  line-height: 1.45;
  font-size: 11px;
  color: var(--text-muted);
}
.switch-track {
  flex: none;
  width: 28px;
  height: 16px;
  padding: 2px;
  box-sizing: border-box;
  border-radius: 10px;
  background: var(--wash-35);
}
.switch-track::before {
  content: '';
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--on-accent);
  box-shadow: 0 1px 2px var(--shadow);
}
[aria-checked='true'] .switch-track {
  background: var(--accent);
}
[aria-checked='true'] .switch-track::before {
  transform: translateX(12px);
}
@media (prefers-reduced-motion: no-preference) {
  .switch-track::before {
    transition: transform 130ms ease-out;
  }
}
</style>
