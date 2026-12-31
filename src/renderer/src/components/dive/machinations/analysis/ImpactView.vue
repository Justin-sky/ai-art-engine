<script setup lang="ts">
import { nextTick, computed, ref, shallowRef, watch } from 'vue'
import { targets, type AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { projectPacks } from '@shared/gameAssets/adapters/projects'
import {
  applyImpact,
  impactGroups,
  type ImpactGoal,
  type ImpactReport,
  type ImpactRow,
  type ImpactSpec
} from '@shared/gameAssets/analysis/impact'
import { impactText } from '@renderer/i18n/locales/analysisImpact'
import { analysisText } from '@renderer/i18n/locales/analysisStudio'
import { fmt } from '../simulation/editor'
import ImpactWorker from './impact.worker?worker'

const props = defineProps<{ project: AnalysisProject; lang: Lang }>()
const emit = defineEmits<{
  fork: [p: AnalysisProject]
  goal: [request: ImpactGoal]
  go: [page: 'numbers' | 'build' | 'repo' | 'world' | 'economy' | 'tune']
}>()
const t = (key: Parameters<typeof impactText>[0]) => impactText(key, props.lang)
const list = computed(() => targets(props.project))
const key = ref('')
const target = computed(() => list.value.find((x) => x.key === key.value))
const source = computed(() => {
  const p = props.project,
    i = p.links[key.value],
    a = p.inventory
  const fact = i != null ? a?.facts[i] : undefined
  return a && fact
    ? a.files[fact.file]!.path + ' · ' + fact.path
    : target.value?.source || t('assumed')
})
const amount = ref<string | number>('')
const loadout = ref<string>()
const report = shallowRef<ImpactReport>()
const error = ref('')
const changesOnly = ref(true),
  details = ref(true),
  limit = ref(60)
function adjust(percent: number) {
  const v = target.value
  if (!v) return
  const candidate = v.value + ((Math.abs(v.value) || 10) * percent) / 100
  amount.value = String(
    percent === 0
      ? v.value
      : Math.max(v.min ?? -Infinity, Math.min(v.max ?? Infinity, Number(candidate.toPrecision(12))))
  )
}
function suggest() {
  adjust(10)
  if (Number(amount.value) === target.value?.value) adjust(-10)
}
watch(
  () => props.project,
  (p) => {
    key.value =
      list.value.find((x) => p.links[x.key] !== undefined)?.key ?? list.value[0]?.key ?? ''
    loadout.value = p.build?.active
    suggest()
  },
  { immediate: true }
)
watch(key, suggest)
const spec = computed<ImpactSpec>(() => ({
  values: key.value ? { [key.value]: Number(amount.value) } : {},
  loadout: loadout.value
}))
const dirty = computed(
  () =>
    loadout.value !== props.project.build?.active ||
    (!!target.value && target.value.value !== Number(amount.value))
)
const views = computed(() => [report.value?.baseline, report.value?.candidate])
const changed = computed(() => report.value?.rows.filter((r) => r.changed).length ?? 0)
const sections = computed(() =>
  impactGroups
    .map((group) => {
      const rows = (report.value?.rows ?? []).filter((r) => r.group === group)
      const changes = rows.filter((r) => r.changed)
      return {
        group,
        count: changes.length,
        total: rows.length,
        rows: changesOnly.value ? changes : rows
      }
    })
    .filter((x) => x.total)
)
function width(row: ImpactRow) {
  const bound = Math.max(Math.abs(row.before ?? 0), Math.abs(row.after ?? 0))
  return bound && row.delta !== undefined
    ? Math.min(50, (Math.abs(row.delta) / bound) * 50) + '%'
    : '0'
}
watch(
  [() => props.project, spec],
  ([project, request], _, cleanup) => {
    report.value = undefined
    error.value = ''
    limit.value = 60
    const v = target.value,
      n = Number(amount.value)
    if (
      v &&
      (!String(amount.value).trim() ||
        !Number.isFinite(n) ||
        n < (v.min ?? -Infinity) ||
        n > (v.max ?? Infinity))
    ) {
      error.value = t('bad')
      return
    }
    let worker: Worker | undefined,
      stale = false
    function fail(message: string) {
      if (!stale) error.value = message
      worker?.terminate()
    }
    const timer = setTimeout(() => {
      try {
        worker = new ImpactWorker()
        worker.onmessage = ({ data }) => {
          if (data.error) fail(data.error)
          else if (!stale) report.value = data.report
          worker?.terminate()
        }
        worker.onerror = (e) => fail(e.message || 'Worker error')
        worker.onmessageerror = () => fail('Invalid response')
        worker.postMessage({ project: projectPacks.preview(project), spec: request })
      } catch (e) {
        fail(String(e))
      }
    }, 160)
    cleanup(() => {
      stale = true
      clearTimeout(timer)
      worker?.terminate()
    })
  },
  { immediate: true, flush: 'sync' }
)
const panel = ref<HTMLElement>()
function reset() {
  adjust(0)
  loadout.value = props.project.build?.active
}
async function jump(group: string, count: number) {
  if (!count) changesOnly.value = false
  await nextTick()
  panel.value?.querySelector('[data-section=' + group + ']')?.scrollIntoView({ block: 'nearest' })
}
function canOptimize(row: ImpactRow) {
  return (
    !!target.value &&
    row.changed &&
    row.before !== undefined &&
    row.after !== undefined &&
    loadout.value === props.project.build?.active &&
    ['formula', 'world', 'balance', 'rate'].includes(row.group)
  )
}
function optimize(row: ImpactRow) {
  if (canOptimize(row))
    emit('goal', { key: key.value, value: Number(amount.value), metric: row.key, goal: row.after! })
}
function fork() {
  if (!report.value || !dirty.value) return
  try {
    emit('fork', applyImpact(props.project, report.value.spec))
  } catch (e) {
    error.value = String(e)
  }
}
</script>
<template>
  <section ref="panel" class="ga-dash impact" data-impact>
    <div class="ga-row">
      <h2>{{ t('heading') }}</h2>
      <span class="ga-fill"></span>
      <button v-if="project.inventory" @click="emit('go', 'repo')">
        {{ analysisText('repo', lang) }}
      </button>
      <button v-if="project.build" @click="emit('go', 'build')">
        {{ analysisText('build', lang) }}
      </button>
      <button
        v-for="id in ['numbers', 'world', 'economy', 'tune'] as const"
        :key="id"
        @click="emit('go', id)"
      >
        {{ analysisText(id, lang) }}
      </button>
    </div>
    <p v-if="!target && !project.build">{{ t('empty') }}</p>
    <div class="ga-box" v-else>
      <div class="ga-row knobs">
        <label v-if="target"
          >{{ t('parameter') }}
          <select v-model="key" data-impact-key>
            <option v-for="v in list" :key="v.key" :value="v.key">
              {{ v.name }} · {{ v.key }}
            </option>
          </select>
        </label>
        <label v-if="target"
          >{{ t('value') }} · {{ fmt(target.value) }} {{ target.unit }} →
          <input
            data-impact-value
            v-model="amount"
            :min="target.min"
            :max="target.max"
            step="any"
            type="number"
          />
        </label>
        <div v-if="target" class="ga-row">
          <button v-for="n in [-10, 10]" :key="n" @click="adjust(n)">
            {{ n > 0 ? '+' : '' }}{{ n }}%
          </button>
        </div>
        <label v-if="project.build"
          >{{ t('loadout') }}
          <select v-model="loadout" data-impact-loadout>
            <option v-for="l in project.build.loadouts" :key="l.id" :value="l.id">
              {{ l.name }}
            </option>
          </select>
        </label>
        <span class="ga-fill"></span>
        <button @click="reset">
          {{ t('reset') }}
        </button>
        <button
          class="sim-primary"
          data-impact-apply
          :disabled="!report || !dirty || !!error"
          @click="fork"
        >
          {{ t('copy') }}
        </button>
      </div>
      <small v-if="target"
        >{{ source }} · {{ t('range') }} {{ target.min ?? '−∞' }} … {{ target.max ?? '∞' }}</small
      >
    </div>
    <p v-if="error" class="warning" role="alert" data-impact-error>{{ error }}</p>
    <p v-else-if="!report" role="status">{{ t('busy') }}</p>
    <template v-else>
      <div class="ga-row info" data-impact-ready>
        <b>{{ t('seed') }} {{ report.seed }} · {{ t('runs') }} {{ report.runs }}</b>
        <small>{{ t('hint') }} {{ t('scope') }}</small>
      </div>
      <div class="pair" v-if="report.baseline">
        <div class="ga-box" v-for="(v, i) in views" :key="i" data-impact-build>
          <template v-if="v"
            ><h3>
              <i>{{ t(i ? 'variant' : 'base') }}</i> {{ v.name }}
              <small v-if="v.style"> · {{ t('configuration') }} {{ v.style }}</small>
            </h3>
            <div>
              <span class="ga-tag" v-for="(bond, j) in v.bonds" :key="j"
                >{{ bond.name }} × {{ bond.tiers.join(' / ') }}</span
              >
              <small v-if="!v.bonds.length">{{ t('none') }}</small>
            </div>
            <details v-if="v.total">
              <summary>{{ t('effects') }} · {{ v.effects.length }} / {{ v.total }}</summary>
              <div
                v-for="(x, j) in v.effects"
                :key="j"
                class="effect"
                :class="{ bond: x.kind === 'synergy' }"
              >
                {{ x.source }} → {{ x.target }} · {{ fmt(x.before) }} → {{ fmt(x.after) }}
              </div>
            </details></template
          >
        </div>
      </div>
      <small v-if="report.baseline"
        >{{ t('shared') }} {{ loadout !== project.build?.active ? t('forkFirst') : '' }}</small
      >
      <div class="ga-row">
        <strong>{{ t('changed') }} {{ changed }} / {{ report.rows.length }}</strong>
        <span class="ga-fill"></span>
        <label class="ga-check"><input type="checkbox" v-model="details" />{{ t('detail') }}</label>
        <label class="ga-check"
          ><input type="checkbox" data-impact-filter v-model="changesOnly" />{{
            t('change')
          }}</label
        >
      </div>
      <div class="stages">
        <button
          v-for="s in sections"
          :key="s.group"
          :class="{ live: s.count }"
          @click="jump(s.group, s.count)"
        >
          {{ t(s.group) }} <b>{{ s.count }} / {{ s.total }}</b>
        </button>
      </div>
      <p v-if="!changed && changesOnly">{{ t('same') }}</p>
      <template v-for="s in sections" :key="s.group">
        <div v-if="s.rows.length" class="ga-box block" :data-section="s.group">
          <div class="line header">
            <h3>{{ t(s.group) }}</h3>
            <span>{{ t('base') }}</span
            ><span>{{ t('variant') }}</span
            ><span class="track"></span><span>{{ t('delta') }}</span>
          </div>
          <div
            class="line"
            v-for="r in s.rows.slice(0, limit)"
            :key="r.key"
            :data-impact-row="r.key"
          >
            <div>
              {{ r.name }}
              <button
                v-if="canOptimize(r)"
                class="use-goal"
                :data-impact-tune="r.key"
                @click="optimize(r)"
              >
                {{ t('optimize') }} ↗
              </button>
              <small v-if="details">{{ r.detail }}</small>
            </div>
            <span>{{ fmt(r.before) }}</span
            ><b>{{ fmt(r.after) }}</b>
            <div class="track" aria-hidden="true">
              <i :class="{ negative: (r.delta ?? 0) < 0 }" :style="{ width: width(r) }"></i>
            </div>
            <strong :class="{ up: (r.delta ?? 0) > 0, down: (r.delta ?? 0) < 0 }"
              >{{ (r.delta ?? 0) > 0 ? '+' : '' }}{{ fmt(r.delta) }}</strong
            >
          </div>
          <button v-if="s.rows.length > limit" @click="limit += 100">{{ t('more') }}</button>
        </div>
      </template>
    </template>
  </section>
</template>
<style scoped>
.impact .ga-row {
  flex-wrap: wrap;
}
.impact h2,
.impact p {
  margin: 0;
}
.knobs {
  align-items: flex-end;
}
.knobs label {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.knobs input {
  width: 130px;
}
.knobs select {
  max-width: min(100%, 300px);
}
.info {
  justify-content: space-between;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.pair > div:last-child {
  border-color: var(--sim-accent);
}
summary {
  cursor: pointer;
  color: var(--sim-dim);
}
.effect {
  margin-top: 6px;
}
.bond,
.live,
.up {
  color: var(--sim-accent);
}
.down {
  color: #e29b53;
}
.stages {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));
  gap: 6px;
}
.stages button {
  display: grid;
  gap: 5px;
  padding: 10px 4px;
  white-space: normal;
}
.stages .live {
  background: var(--sim-tint);
  border-color: var(--sim-accent);
  color: var(--sim-accent);
}
.block {
  gap: 0;
  padding-block: 10px;
}
.line {
  display: grid;
  grid-template-columns: minmax(0, 2.3fr) repeat(2, minmax(0, 1fr)) 1.3fr minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  text-align: right;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  padding: 9px 0;
}
.line > :first-child {
  text-align: left;
}
.impact .use-goal {
  font-size: 11px;
  color: var(--sim-accent);
  background: var(--sim-tint);
  border: 0;
  padding: 3px 6px;
  margin-left: 6px;
}
.line small {
  display: block;
  font-family: monospace;
}
.line + .line {
  border-top: 1px solid var(--border);
}
.header {
  color: var(--sim-dim);
}
.line:not(.header) .track {
  position: relative;
  height: 6px;
  background: var(--border);
  border-radius: 4px;
}
.line:not(.header) .track::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -3px;
  height: 12px;
  width: 1px;
  background: var(--sim-dim);
}
.track i {
  position: absolute;
  left: 50%;
  height: 100%;
  background: var(--sim-accent);
}
.track .negative {
  left: auto;
  right: 50%;
  background: #e29b53;
}
@container gameanalysis (max-width:720px) {
  .pair {
    grid-template-columns: 1fr;
  }
  .line {
    grid-template-columns: minmax(0, 1.6fr) repeat(3, minmax(0, 1fr));
    font-size: 12px;
    gap: 4px;
  }
  .track {
    display: none;
  }
}
</style>
