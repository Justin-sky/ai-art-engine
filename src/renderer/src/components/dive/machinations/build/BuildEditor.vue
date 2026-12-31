<script lang="ts">
import type { BuildReport } from '@shared/gameAssets/build/types'
// A deliberate pin survives a round trip to the numerical editor in this window.
const pinned = new Map<string, BuildReport>()
</script>
<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import type { BuildDocument } from '@shared/gameAssets/build/types'
import { parseBuild } from '@shared/gameAssets/build/kernel'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import { pages, setupBuild, download, type Page } from './state'
import Board from './Board.vue'
import Catalog from './Catalog.vue'
import Bindings from './Bindings.vue'
import Analysis from './Analysis.vue'
import Archetypes from './Archetypes.vue'
import SynergyMap from './SynergyMap.vue'
import BuildImpact from './BuildImpact.vue'
import '../simulation/simulation.css'
import './build.css'
const props = defineProps<{
  source: string
  sessionKey?: string
  published?: boolean
  numerical?: NumericalDocument
  target?: HTMLElement | null
  sourceError?: string
  canvas?: boolean
  running?: boolean
  blocked?: boolean
}>()
const emit = defineEmits<{ change: [doc: BuildDocument]; close: []; publish: []; numbers: [] }>()
const e = setupBuild(
  () => props.source,
  () => props.numerical,
  (d) => emit('change', d)
)
const { l } = e
const icons: Record<Page, string> = {
  board: '◇',
  impact: '↯',
  archetypes: '◎',
  network: '⌘',
  attributes: '#',
  slots: '▦',
  components: '□',
  synergies: '✧',
  bindings: '⇄',
  search: '⌕',
  matrix: '▥',
  findings: '△',
  files: '≡'
}
function count(p: Page) {
  if (p === 'board') return e.doc.loadouts.length
  if (p === 'archetypes') return e.doc.archetypes?.length
  if (p === 'attributes' || p === 'slots' || p === 'components' || p === 'synergies')
    return e.doc[p].length
  if (p === 'findings') return e.report?.findings.filter((f) => f.code !== 'inactive').length
  return undefined
}
const disabled = computed(() => !!(e.error || props.sourceError || e.linkError))
const file = ref<HTMLInputElement>()
const repair = ref('')
watch(
  () => [props.source, e.locked],
  () => {
    if (e.locked) repair.value = props.source
  },
  { immediate: true }
)
function restoreDocument() {
  try {
    e.install(parseBuild(repair.value))
  } catch (error) {
    e.message = String(error)
  }
}
const pinKey = computed(() => (props.sessionKey ? props.sessionKey + '/' + e.doc.id : ''))
watch(
  pinKey,
  (key) => {
    e.baseline = key ? pinned.get(key) : undefined
  },
  { immediate: true }
)
watch(
  () => e.baseline,
  (value) => {
    const key = pinKey.value
    if (!key) return
    pinned.delete(key)
    if (value) pinned.set(key, value)
    if (pinned.size > 5) pinned.delete(pinned.keys().next().value!)
  }
)
onMounted(() => {
  // Re-evaluate the linked document in a worker. Stored output could be stale after upstream edits.
  if (props.published && !disabled.value) e.run('all', true)
})
function start() {
  if (window.confirm(l('restart'))) e.install(e.blank())
}
function publish() {
  e.commit()
  if (!disabled.value || props.running) emit('publish')
}
defineExpose({ e })
</script>
<template>
  <div class="sim-ui sim-editor build-app" data-build-editor @pointerdown.stop @keydown.stop>
    <Teleport :to="target || 'body'" :disabled="!target">
      <header class="sim-ui sim-head" :class="{ docked: target }" @keydown.stop @pointerdown.stop>
        <button v-if="canvas && !target" @click="emit('close')">← {{ l('back') }}</button>
        <strong class="sim-brand"><b>◇</b>{{ l('build') }}</strong>
        <slot name="analysis" />
        <input
          class="sim-title"
          v-model.lazy="e.doc.title"
          :aria-label="l('name')"
          :disabled="!!e.locked"
        />
        <button :title="l('undo')" :disabled="!e.canUndo" @click="e.undo">↶</button
        ><button :title="l('redo')" :disabled="!e.canRedo" @click="e.redo">↷</button>
        <div class="sim-flex" />
        <span v-if="e.busy" class="sim-note">{{ l(e.phase) }} · {{ e.progress }}%</span>
        <span v-else class="sim-note sim-info"
          >{{ l('runs') }} {{ e.doc.settings.runs }} · {{ l('seed') }}
          {{ e.doc.settings.seed }}</span
        >
        <button :disabled="!!e.error" @click="download(e.doc.id + '.build', e.doc)">↓ JSON</button>
        <button
          class="sim-primary"
          data-build-run
          :disabled="disabled && !e.busy"
          @click="e.busy ? e.cancel() : e.run()"
        >
          {{ e.busy ? '■ ' + l('stop') : '▶ ' + l('runAll') }}
        </button>
        <button
          v-if="canvas"
          :disabled="!running && (blocked || disabled || e.busy)"
          @click="publish"
        >
          {{ running ? '■ ' + l('stop') : l('run') }}
        </button>
      </header>
    </Teleport>
    <div class="sim-body">
      <nav class="sim-nav">
        <button
          v-for="p in pages"
          :key="p"
          :data-build-tab="p"
          :class="{ active: p === e.page }"
          :title="l(p)"
          :disabled="!!e.locked && p !== 'files'"
          @click="e.go(p)"
        >
          <i>{{ icons[p] }}</i
          ><span>{{ l(p) }}</span
          ><small>{{ count(p) }}</small>
        </button>
      </nav>
      <main class="build-main">
        <div v-if="e.error || sourceError || e.linkError || e.message" class="build-warning">
          <strong v-if="e.error">{{ l('unsaved') }} · </strong
          >{{ e.error || sourceError || e.linkError }}
          <span v-if="e.message">{{ e.message }}</span>
          <button v-if="e.message" @click="e.message = ''">×</button>
        </div>
        <BuildImpact :key="pinKey" :session-key="pinKey" @numbers="emit('numbers')" />
        <Board v-if="e.page === 'board'"><slot name="empty" /></Board>
        <Archetypes v-else-if="e.page === 'archetypes'" />
        <SynergyMap v-else-if="e.page === 'network'" />
        <Bindings v-else-if="e.page === 'bindings'" @numbers="emit('numbers')" />
        <Analysis v-else-if="e.page === 'search' || e.page === 'matrix' || e.page === 'findings'" />
        <div v-else-if="e.page === 'files'" class="b-scroll">
          <div class="b-content">
            <div class="b-line">
              <h2>{{ l('files') }}</h2>
              <div class="sim-flex" />
              <button @click="start">{{ l('newModel') }}</button
              ><button @click="file?.click()">↑ {{ l('import') }}</button
              ><input
                ref="file"
                type="file"
                hidden
                accept=".json,application/json"
                @change="e.fromFile"
              /><button :disabled="!!e.error" @click="download(e.doc.id + '.build', e.doc)">
                ↓ {{ l('save') }}</button
              ><button :disabled="!e.report" @click="download(e.doc.id + '.results', e.report)">
                ↓ {{ l('report') }}
              </button>
            </div>
            <section v-if="e.locked" class="b-card">
              <label
                >{{ l('repairBuild')
                }}<textarea v-model="repair" class="mono" rows="16" spellcheck="false" />
              </label>
              <div class="b-line">
                <button @click="repair = source">{{ l('reset') }}</button>
                <button class="sim-primary" @click="restoreDocument">{{ l('apply') }}</button>
              </div>
            </section>
            <section class="b-card" v-else>
              <div class="b-grid">
                <label>{{ l('name') }}<input v-model.lazy="e.doc.title" /></label
                ><label>{{ l('id') }}<input v-model.lazy="e.doc.id" /></label
                ><label>{{ l('revision') }}<input v-model.lazy="e.doc.revision" /></label>
              </div>
              <label>{{ l('notes') }}<textarea v-model.lazy="e.doc.notes" rows="8" /></label>
            </section>
          </div>
        </div>
        <Catalog v-else-if="e.page !== 'impact'" :key="e.page" :group="e.page" />
      </main>
    </div>
  </div>
</template>
