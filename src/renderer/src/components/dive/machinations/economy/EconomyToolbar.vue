<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { download, field, useEconomy, type CanvasTools, type Mode } from './studio'

const props = defineProps<{ canvas?: CanvasTools }>()
const e = useEconomy()
const { l } = e
const mode = ref<Mode>('experiment')
const modes: Mode[] = ['single', 'experiment', 'summary', 'compare']
const ready = computed(() => !!e.attached && !e.choosing)
const runnable = computed(() => ready.value && !e.issues.length)
const title = computed(() => e.attached?.title || props.canvas?.title || l('title'))
const titleHint = computed(() =>
  [...new Set([props.canvas?.title, title.value, ready.value && l('changeTemplate')])]
    .filter(Boolean)
    .join('\n')
)
const header = ref<HTMLElement>()
const moreId = useId()
const width = ref(0)
const overflow = computed(() => width.value < (props.canvas ? 1180 : 860))
const foldActions = computed(() => width.value < (props.canvas ? 810 : 660))
const foldHistory = computed(() => width.value < 600)
const foldOptions = computed(() => width.value < 500)
const showMore = computed(
  () => overflow.value && (!!props.canvas || runnable.value || foldActions.value)
)

function closeMenu() {
  header.value?.querySelector<HTMLElement>(':popover-open')?.hidePopover()
}
watch(header, (el, _, cleanup) => {
  if (!el) return
  width.value = el.clientWidth
  const observer = new ResizeObserver(() => {
    if (width.value === el.clientWidth) return
    width.value = el.clientWidth
    closeMenu()
  })
  observer.observe(el)
  cleanup(() => observer.disconnect())
})
watch([ready, showMore], closeMenu)
function showSettings() {
  closeMenu()
  e.page = 'settings'
}
function setScenario(ev: Event) {
  const id = field(ev)
  e.edit((plan) => {
    plan.settings.scenario = id
  })
}
function exportPlan() {
  if (e.attached)
    download((e.attached.id || 'plan') + '.economy.json', JSON.stringify(e.attached, null, 2))
  closeMenu()
}
function publish() {
  closeMenu()
  props.canvas?.publish()
}
</script>
<template>
  <Teleport :to="canvas?.target || 'body'" :disabled="!canvas?.target">
    <header
      v-if="canvas || ready"
      ref="header"
      class="mx-eco eco-toolbar"
      :class="{ docked: canvas?.target, compact: foldOptions }"
      @keydown.stop
      @pointerdown.stop
    >
      <button v-if="canvas && !canvas.target" type="button" @click="canvas.close">
        ← {{ l('back') }}
      </button>
      <slot name="analysis" />
      <button
        v-if="ready"
        type="button"
        class="eco-title"
        :title="titleHint"
        @click="e.choosing = true"
      >
        <span class="eco-status-dot" /><strong class="eco-text-cut">{{ title }}</strong>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path
            d="m2.5 4.5 3.5 3.5 3.5-3.5"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <strong v-else class="eco-text-cut" :title="titleHint">{{ title }}</strong>
      <!-- Render each action once, either inline or in the native overflow popover. -->
      <div
        v-for="menu in [false, true]"
        :id="menu ? moreId : undefined"
        :key="String(menu)"
        :class="menu ? 'eco-more-panel' : 'eco-inline-actions'"
        :popover="menu ? 'auto' : undefined"
        :aria-label="menu ? l('toolbarMore') : undefined"
      >
        <div v-if="ready && menu === foldHistory" class="eco-history">
          <button
            class="eco-icon"
            type="button"
            :aria-label="l('undo')"
            :title="l('undo')"
            :disabled="!e.canUndo"
            @click="e.undo"
          >
            ↶ <span v-if="menu">{{ l('undo') }}</span>
          </button>
          <button
            class="eco-icon"
            type="button"
            :aria-label="l('redo')"
            :title="l('redo')"
            :disabled="!e.canRedo"
            @click="e.redo"
          >
            ↷ <span v-if="menu">{{ l('redo') }}</span>
          </button>
        </div>
        <span v-if="!menu" class="eco-fill" />
        <template v-if="menu === overflow">
          <span
            v-if="canvas"
            class="eco-status"
            :class="{ 'eco-cost': canvas.missing }"
            :title="canvas.status"
            >{{ canvas.status }}</span
          >
          <button
            v-if="runnable"
            type="button"
            class="eco-meta"
            :title="l('settings')"
            @click="showSettings"
          >
            {{ e.plan.settings.players }} {{ l('players') }} · {{ e.plan.settings.ticks }}
            {{ l('ticks') }} · {{ l('seed') }} {{ e.plan.settings.seed }}
          </button>
        </template>
        <template v-if="runnable && menu === foldOptions">
          <label>
            <span v-if="menu">{{ l('scenario') }}</span>
            <select
              data-scenario
              :aria-label="l('scenario')"
              :title="e.scenarioName(e.scenario)"
              :value="e.scenario"
              @change="setScenario"
            >
              <option value="baseline">{{ l('baseline') }}</option>
              <option v-for="s in e.plan.scenarios" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
          </label>
          <label>
            <span v-if="menu">{{ l('mode') }}</span>
            <select v-model="mode" data-mode :title="l(mode)" :aria-label="l('mode')">
              <option v-for="item in modes" :key="item" :value="item">
                {{ l(item) }}{{ item === 'single' ? '' : ' × ' + e.plan.settings.runs }}
              </option>
            </select>
          </label>
        </template>
        <template v-if="!menu">
          <button v-if="e.busy" class="eco-danger" type="button" @click="e.cancel">
            {{ l('stop') }} <span v-if="!foldOptions">{{ e.progress }}%</span>
          </button>
          <button
            v-else-if="runnable"
            type="button"
            class="eco-primary"
            data-run
            :title="l('runHere')"
            @click="e.run(mode)"
          >
            <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
              <path fill="currentColor" d="M1 1 9 6 1 11Z" />
            </svg>
            {{ l('simulate') }}
          </button>
        </template>
        <button
          v-if="canvas && menu === (foldActions && !canvas.running)"
          type="button"
          class="publish"
          :class="{ 'eco-danger': canvas.running }"
          :aria-label="l(canvas.running ? 'stopCanvas' : 'publish')"
          :disabled="!canvas.running && canvas.blocked"
          :title="canvas.running ? l('stopCanvas') : canvas.missing ? canvas.status : l('publish')"
          @click="publish"
        >
          <template v-if="canvas.running && foldActions">
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
              <rect width="9" height="9" rx="1.5" fill="currentColor" />
            </svg>
            {{ l('canvas') }}
          </template>
          <template v-else>{{ l(canvas.running ? 'stopCanvas' : 'publish') }}</template>
        </button>
        <button
          v-if="ready && menu === foldActions"
          type="button"
          :aria-label="l('exportPlan')"
          :title="l('exportPlan')"
          @click="exportPlan"
        >
          ↓ {{ menu ? l('exportPlan') : 'JSON' }}
        </button>
        <button
          v-if="!menu && showMore"
          type="button"
          class="eco-more"
          :class="{ 'eco-cost': canvas?.missing }"
          :aria-label="l('toolbarMore')"
          :title="canvas?.missing ? canvas.status : l('toolbarMore')"
          :popovertarget="moreId"
        >
          <svg viewBox="0 0 18 6" width="16" height="6" fill="currentColor" aria-hidden="true">
            <circle v-for="x in [3, 9, 15]" :key="x" :cx="x" cy="3" r="1.5" />
          </svg>
        </button>
      </div>
    </header>
  </Teleport>
</template>

<style scoped>
.mx-eco.eco-toolbar {
  width: 100%;
  flex: none;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  overflow: visible;
  container: none;
  border-bottom: 1px solid var(--border);
  background: var(--bg-panel);
}
.mx-eco.eco-toolbar.docked {
  background: transparent;
  border: 0;
  padding: 0;
}
.eco-inline-actions,
.eco-inline-actions label {
  display: contents;
}
.mx-eco.eco-toolbar button,
.mx-eco.eco-toolbar select {
  flex: none;
  height: 24px;
  min-height: 24px;
  border-radius: 5px;
  padding: 2px 8px;
}
.eco-toolbar button.eco-title {
  flex: 0 1 auto;
  padding: 0 3px;
  gap: 7px;
  border: 0;
  background: transparent;
  max-width: min(34%, 420px);
  font-size: 13px;
}
.eco-title strong {
  font-weight: 600;
}
.eco-title svg {
  flex: none;
  color: var(--eco-dim);
}
.eco-toolbar .eco-history {
  display: flex;
  gap: 3px;
}
.eco-toolbar button.eco-icon,
.eco-toolbar button.eco-more {
  padding: 0 5px;
  min-width: 26px;
  min-height: 24px;
  background: transparent;
}
.eco-toolbar button.eco-primary {
  padding: 0 11px;
}
.eco-status,
.eco-toolbar button.eco-meta {
  font-size: 11.5px;
  color: var(--eco-dim);
}
.eco-status.eco-cost {
  color: var(--eco-negative);
}
.eco-inline-actions .eco-status {
  max-width: 14%;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.eco-toolbar button.eco-meta {
  background: none;
  border: 0;
}
.eco-toolbar .eco-inline-actions select {
  padding-inline: 6px 3px;
  max-width: min(18%, 172px);
}
.eco-toolbar .eco-inline-actions select[data-mode] {
  max-width: min(24%, 142px);
}
.eco-more-panel {
  position: fixed;
  inset: auto;
  position-area: bottom span-left;
  justify-self: end;
  position-try-fallbacks: flip-block, flip-inline;
  margin: 6px 0;
  padding: 12px;
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: 0 8px 32px #0003;
  border: 1px solid var(--border);
  border-radius: 10px;
  max-width: calc(100vw - 20px);
  width: 262px;
  max-height: min(440px, 80vh);
  overflow: auto;
}
.eco-more-panel:popover-open {
  display: grid;
  gap: 8px;
  grid-template-columns: minmax(0, 1fr);
}
.eco-more-panel .eco-status {
  overflow-wrap: anywhere;
}
.eco-toolbar .eco-more-panel button,
.eco-toolbar .eco-more-panel select {
  width: 100%;
  height: auto;
  min-height: 30px;
}
.eco-more-panel .eco-history button {
  flex: 1;
  font-size: 13px;
}
.eco-more-panel button.eco-meta {
  white-space: normal;
  padding: 0;
  justify-content: flex-start;
  text-align: left;
}
.mx-eco.eco-toolbar.compact {
  gap: 4px;
}
.compact button.eco-title {
  max-width: none;
}
.compact button.eco-primary {
  padding-inline: 7px;
}
.compact button.publish {
  padding-inline: 5px;
}
.compact .eco-status-dot {
  display: none;
}
</style>
