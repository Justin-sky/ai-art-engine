<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Level } from '@shared/gameAssets/levels/types'
import type { LevelTrial } from '@shared/gameAssets/levels/trials'
import { trialAdapter } from '@shared/gameAssets/adapters/play'
import { levelPresentation } from './adapters/levels'
import { levelValues, trialProject } from '@shared/gameAssets/levels/processInputs'
import LevelProcess from './LevelProcess.vue'
import { levelTrialText, type LevelTrialText } from '@renderer/i18n/locales/levelTrial'
import { fmt } from '../simulation/editor'
import WorkerApp from './levelTrial.worker?worker'
import type { TrialJob, TrialReply } from './levelTrial.worker'

const props = defineProps<{
  project: AnalysisProject
  level: Level
  lang: Lang
  generic?: boolean
}>()
const presentation = computed(() => levelPresentation(props.level))
const t = (key: LevelTrialText) =>
  presentation.value?.labels[key]?.(props.lang) ?? levelTrialText(key, props.lang)
const encounter = computed(() => trialAdapter(props.level.trial?.kind))
const duel = computed(() => props.level.trial?.kind === 'duel')
const choices = computed(() => props.project.build?.loadouts ?? [])
const target = computed(() => {
  const trial = props.level.trial
  if (!trial) return
  if (trial.kind !== 'duel') return presentation.value?.target(props.level, props.lang)
  return choices.value.find((l) => l.id === trial.opponent)?.name
})
const unavailable = computed(() => {
  const { trial } = props.level
  const { numerical, build } = props.project
  if (!trial) return t('unavailable')
  if (trial.kind !== 'duel') {
    if (
      encounter.value?.model !== numerical.id ||
      !encounter.value.available(props.level) ||
      !numerical.processes.some((v) => v.id === encounter.value?.process)
    )
      return t('missingModel')
  } else if (
    !build ||
    !target.value ||
    !Object.keys(build.bindings.self).length ||
    !Object.keys(build.bindings.other).length ||
    !numerical.processes.some((v) => v.id === build.bindings.process)
  )
    return t('missingBuild')
  return ''
})
const selected = ref('')
const results = shallowRef<{ id: string; report: LevelTrial }[]>([])
const current = computed(
  () => (results.value.find((v) => v.id === selected.value) ?? results.value.at(-1))?.report
)
const rule = computed(() =>
  props.project.numerical.processes.find((p) => p.id === current.value?.process)
)
const errors = ref<string[]>([])
const done = ref(0),
  total = ref(0)
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  total.value = 0
}
function clear() {
  stop()
  results.value = []
  errors.value = []
}
watch(
  [() => props.project, () => props.level, () => props.lang],
  () => {
    clear()
    selected.value = props.project.build?.active ?? ''
  },
  { immediate: true }
)
onBeforeUnmount(stop)

function run(all: boolean) {
  if (total.value || unavailable.value) return
  const loadouts = [selected.value]
  if (all)
    for (const choice of choices.value) if (choice.id !== selected.value) loadouts.push(choice.id)
  errors.value = []
  done.value = 0
  total.value = loadouts.length
  function fail(reason: string) {
    errors.value.push(reason)
    stop()
  }
  try {
    const w = (worker = new WorkerApp())
    w.onerror = (e) => {
      if (w === worker) fail(e.message || t('error'))
    }
    w.onmessageerror = () => {
      if (w === worker) fail(t('error'))
    }
    w.onmessage = ({ data }: MessageEvent<TrialReply>) => {
      if (w !== worker) return
      const { id } = data
      if ('error' in data) errors.value.push(id + ' · ' + data.error)
      else {
        const rows = results.value.slice()
        const index = rows.findIndex((r) => r.id === id)
        rows[index < 0 ? rows.length : index] = { id, report: data.result }
        results.value = rows
      }
      if (++done.value === total.value) stop()
    }
    const level = toRaw(props.level)
    w.postMessage({
      project: trialProject(toRaw(props.project), props.lang),
      level: { id: level.id, ...levelValues(level), trial: level.trial },
      loadouts
    } satisfies TrialJob)
  } catch (e) {
    fail(String(e))
  }
}
function difference(rate: number) {
  const d = 100 * (rate - results.value[0]!.report.rate)
  return (d > 0 ? '+' : '') + d.toFixed(2) + ' ' + t('pp')
}
</script>
<template>
  <section class="ga-box trial" data-level-trial>
    <LevelProcess v-if="generic && !level.trial" :project="project" :level="level" :lang="lang" />
    <p v-else-if="unavailable">{{ unavailable }}</p>
    <template v-else>
      <div class="ga-row">
        <h3>{{ t('trial') }}</h3>
        <span class="ga-tag">{{ t('opponent') }} · {{ target }}</span>
        <span class="ga-fill" />
        <small>{{ t('seed') }} {{ project.seed }}</small>
      </div>
      <p>{{ t('scope') }}</p>
      <div class="ga-row">
        <select
          v-if="choices.length"
          v-model="selected"
          data-level-loadout
          :aria-label="t('own')"
          :disabled="!!total"
        >
          <option v-for="l in choices" :key="l.id" :value="l.id">{{ l.name }} · {{ l.id }}</option>
        </select>
        <button class="sim-primary" data-level-run :disabled="!!total" @click="run(false)">
          {{ t('run') }}
        </button>
        <button v-if="choices.length > 1" data-level-compare :disabled="!!total" @click="run(true)">
          {{ t('compare') }} ({{ choices.length }})
        </button>
        <span class="ga-fill" />
        <template v-if="total">
          <span role="status">{{ done }} / {{ total }}</span>
          <button @click="stop">{{ t('cancel') }}</button>
        </template>
        <button v-else-if="results.length || errors.length" @click="clear">{{ t('clear') }}</button>
      </div>
      <p v-for="(error, i) in errors" :key="i" class="warning" role="alert">
        {{ t('error') }} · {{ error }}
      </p>
      <div v-if="current" class="ga-stack" data-level-result>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('own') }}</th>
                <th>{{ t('rate') }}</th>
                <th v-if="results.length > 1">{{ t('difference') }}</th>
                <th>{{ t('games') }}</th>
                <th>{{ t('record') }}</th>
                <th>{{ t('rounds') }}</th>
                <th>{{ t('timeouts') }}</th>
                <th v-for="column in presentation?.columns" :key="column.key">
                  {{ column.label(lang) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="({ id, report: r }, i) in results"
                :key="id"
                :class="{ highlight: r === current }"
              >
                <td>
                  <button
                    :aria-pressed="r === current"
                    :title="id"
                    :disabled="!!total"
                    @click="selected = id"
                  >
                    {{ r.loadout }}
                  </button>
                </td>
                <td class="rate">
                  <b>{{ (100 * r.rate).toFixed(2) }}%</b>
                  <div><i :style="{ width: 100 * r.rate + '%' }" /></div>
                </td>
                <td v-if="results.length > 1">{{ i ? difference(r.rate) : '—' }}</td>
                <td>{{ r.games }}</td>
                <td>
                  {{ r.wins }} / <template v-if="duel">{{ r.draws }} / </template>{{ r.losses }}
                </td>
                <td>{{ r.meanSteps.toFixed(2) }}</td>
                <td>{{ r.timeouts }}</td>
                <td v-for="column in presentation?.columns" :key="column.key">
                  {{ fmt(column.read(r)) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="rule" class="ga-row">
          <strong>{{ current.loadout }}</strong>
          <small>{{ t('limit') }} {{ current.maxSteps }}</small>
          <small
            >{{ t('victory') }} <code>{{ rule.success }}</code></small
          >
          <small v-if="duel && project.build?.bindings.draw != null">
            {{ t('draw') }} <code>{{ project.build?.bindings.draw }}</code>
          </small>
        </div>
        <p>{{ current.notes.join(' ') }}</p>
        <template v-if="current.economy">
          <div class="ga-row">
            <b>{{ t('economy') }}</b>
            <span
              >{{ current.economy.ticks }} {{ t('ticks') }} · {{ t('successes') }}
              {{ current.economy.wins }} / {{ current.economy.attempts }}</span
            >
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>{{ t('resource') }}</th>
                  <th>{{ t('opening') }}</th>
                  <th>{{ t('issued') }}</th>
                  <th>{{ t('consumed') }}</th>
                  <th>{{ t('closing') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="b in current.economy.balances" :key="b.id">
                  <td>{{ b.name }}</td>
                  <td>{{ fmt(b.opening) }}</td>
                  <td>{{ fmt(b.issued) }}</td>
                  <td>{{ fmt(b.consumed) }}</td>
                  <td>
                    <b>{{ fmt(b.closing) }}</b>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <p v-else>
          {{ t(encounter?.excludesEconomy(level, project.economy.id) ? 'excluded' : 'noEconomy') }}
        </p>
      </div>
    </template>
  </section>
</template>
<style scoped>
.trial {
  min-width: 0;
  grid-column: 1/-1;
  overflow-wrap: anywhere;
}
.trial p,
.trial small {
  color: var(--sim-dim);
  font-size: 12px;
  line-height: 1.6;
}
.trial select {
  flex: 1 1 210px;
  max-width: min(100%, 360px);
}
.scroll {
  min-width: 0;
  overflow: auto;
  max-height: 320px;
}
table {
  width: 100%;
  border-spacing: 0;
  font-size: 12px;
  white-space: nowrap;
}
th,
td {
  padding: 7px 9px;
  text-align: end;
  border-bottom: 1px solid var(--border);
}
th {
  color: var(--sim-dim);
  background: var(--bg-panel);
  position: sticky;
  top: 0;
  font-weight: 500;
}
th:first-child,
td:first-child {
  text-align: start;
}
td button {
  background: transparent;
  border-color: transparent;
  white-space: normal;
  text-align: start;
  max-width: 215px;
  overflow-wrap: anywhere;
}
.highlight {
  background: var(--sim-tint);
}
.highlight button,
.rate {
  color: var(--sim-accent);
}
.rate div {
  min-width: 65px;
  height: 4px;
  border-radius: 4px;
  background: var(--border);
  margin-top: 3px;
}
.rate i {
  display: block;
  height: 100%;
  background: var(--sim-accent);
  border-radius: inherit;
}
</style>
