<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { DraftConfig, DraftRun, DraftMove } from '@shared/gameAssets/draft/types'
import type { Level, LevelSimulation } from '@shared/gameAssets/levels/types'
import { trialProject } from '@shared/gameAssets/levels/processInputs'
import {
  stageHasDraws,
  type StageJob,
  type StagePolicy,
  type StageReplay as Replay
} from '@shared/gameAssets/levels/stage'
import { maxStageSamples, type StageComparison } from '@shared/gameAssets/levels/stageComparison'
import { draftText, pct, type DraftText } from '@renderer/i18n/locales/draft'
import { stageText, type StageText } from '@renderer/i18n/locales/levelStage'
import { downloadFile } from '../simulation/editor'
import StageWorker from './stage.worker?worker'
import type { StageRequest } from './stage.worker'
import StageEditor from './StageEditor.vue'
import type { StageDefaults } from '@shared/gameAssets/levels/stage'
import StageReplay from './StageReplay.vue'

const props = defineProps<{
  lang: Lang
  project: AnalysisProject
  level: Level
  active: boolean
  defaults?: StageDefaults
  draft?: DraftConfig
  run?: DraftRun
  loadout?: string
  moves?: DraftMove[]
}>()
const emit = defineEmits<{ apply: [model: LevelSimulation] }>()
const t = (k: StageText) => stageText(k, props.lang)
const d = (k: DraftText) => draftText(k, props.lang)
const withDraws = computed(() => stageHasDraws(props.level))
const policyName = (p: StagePolicy | 'manual') =>
  p === 'off' ? t(withDraws.value ? 'off' : 'baseline') : p === 'manual' ? t('manual') : d(p)
const steps = computed(() => props.level.simulation?.steps ?? [])
const rules = computed(() =>
  steps.value.flatMap((step) => [...(step.before ?? []), ...(step.after ?? [])])
)
const inOrder = computed(() => rules.value.every((rule) => !rule.group && rule.when === undefined))
const editing = ref(false)
const busy = ref(false)
const progress = ref(0)
const error = ref('')
const report = shallowRef<StageComparison>()
const replay = shallowRef<Replay>()
const samples = ref(props.defaults?.samples ?? 128)
const sample = ref(0)
const seed = ref(props.project.seed)
const loadout = ref(props.project.build?.active)
const selected = ref<StagePolicy>('off')
const row = computed(() => report.value?.rows.find((r) => r.policy === selected.value))
const job = computed<StageJob>(() => {
  const { numerical, build } = trialProject(toRaw(props.project), props.lang)
  return {
    project: { numerical, build, seed: props.run?.seed ?? seed.value },
    level: toRaw(props.level),
    draft: toRaw(props.draft),
    run: toRaw(props.run),
    loadout: props.loadout || loadout.value
  }
})
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}
onBeforeUnmount(stop)
function submit(data: StageRequest) {
  stop()
  error.value = ''
  progress.value = 0
  busy.value = true
  try {
    const app = new StageWorker()
    worker = app
    app.onmessage = ({ data }) => {
      if (app !== worker) return
      if (data.total) {
        progress.value = data.done / data.total
        return
      }
      if (data.error) error.value = data.error
      if (data.report) report.value = data.report
      if (data.replay) {
        replay.value = data.replay
        if (data.replay.policy !== 'manual') selected.value = data.replay.policy
      }
      stop()
    }
    app.onerror = (e) => {
      if (app !== worker) return
      error.value = e.message || 'Worker error'
      stop()
    }
    app.postMessage(data)
  } catch (e) {
    error.value = String(e)
    stop()
  }
}
function edit() {
  stop()
  editing.value = true
}
function compare() {
  sample.value = 0
  report.value = undefined
  replay.value = undefined
  submit({ job: job.value, samples: samples.value })
}
function inspect(policy: StagePolicy, index = sample.value) {
  const s = report.value?.rows.find((r) => r.policy === policy)?.samples[index]
  if (!s) return
  sample.value = index
  submit({ job: job.value, policy, seed: s.seed })
}
function manual(
  moves: DraftMove[] = [],
  refresh = 0,
  selectedSeed = replay.value?.seed ?? job.value.project.seed
) {
  submit({
    job: job.value,
    seed: selectedSeed,
    policy: 'manual',
    options: {
      moves: moves.map(({ selected, refresh, random }) => ({
        selected: [...selected],
        refresh,
        random
      })),
      refresh
    }
  })
}
function useSaved() {
  sample.value = 0
  manual(props.moves, 0, job.value.project.seed)
}
function save() {
  downloadFile(
    'stage-comparison.json',
    JSON.stringify({ job: job.value, report: report.value, replay: replay.value }, null, 2)
  )
}
watch([job, samples], () => {
  stop()
  report.value = undefined
  replay.value = undefined
  error.value = ''
})
watch(
  () => props.active,
  (active) => {
    if (!active) stop()
    else if (props.level.simulation && !report.value && !editing.value) compare()
  },
  { immediate: true }
)
</script>
<template>
  <div class="ga-stack stage" data-stage-panel>
    <section v-if="!editing" class="ga-box">
      <div class="ga-row">
        <h3>{{ t('stage') }}</h3>
        <span v-if="level.simulation" class="ga-tag">{{
          t(level.simulation.evidence ?? 'assumed')
        }}</span>
        <span v-if="steps.length"
          >{{ steps.length }} {{ t('steps') }} · {{ rules.length }} {{ t('ruleCount') }}</span
        >
        <span class="ga-fill" />
        <button data-stage-edit @click="edit">
          {{ t(level.simulation ? 'editor' : 'create') }}
        </button>
      </div>
      <p v-if="!level.simulation">{{ t('noModel') }}</p>
      <template v-else>
        <small v-if="level.goal">{{ level.goal }} · {{ t('evidence') }}</small>
        <div class="ga-fields">
          <label v-if="!run && project.build"
            >{{ d('loadout')
            }}<select v-model="loadout">
              <option v-for="l in project.build.loadouts" :key="l.id" :value="l.id">
                {{ l.name }}
              </option>
            </select></label
          >
          <label v-if="!run"
            >{{ d('seed')
            }}<input v-model.number.lazy="seed" type="number" step="1" data-stage-seed
          /></label>
          <label
            >{{ t('samples')
            }}<input
              v-model.number.lazy="samples"
              data-stage-samples
              type="number"
              min="1"
              :max="maxStageSamples"
              step="1"
          /></label>
          <button v-if="!busy" class="sim-primary" data-stage-compare @click="compare">
            {{ t(report ? 'rerun' : 'run') }}
          </button>
          <button v-else data-stage-stop @click="stop">{{ t('stop') }} {{ pct(progress) }}</button>
          <button
            v-if="report && replay"
            data-stage-export
            :title="t('saveHint')"
            :disabled="busy"
            @click="save"
          >
            ↓ {{ t('export') }}
          </button>
        </div>
        <p role="alert" class="warning" data-stage-error v-if="error">{{ error }}</p>
        <p v-if="report?.partial.length" class="warning">
          {{ t('partial') }} · {{ report.partial.join(' / ') }}
        </p>
        <template v-if="report">
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>{{ t('name') }}</th>
                  <th>{{ t('rate') }}</th>
                  <th>{{ t('interval') }}</th>
                  <th>{{ t('clear') }}</th>
                  <th>{{ t('failed') }}</th>
                  <th>{{ t('limit') }}</th>
                  <th v-if="withDraws">{{ t('delta') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="r in report.rows"
                  :key="r.policy"
                  :class="{ chosen: r.policy === selected }"
                  :data-stage-policy="r.policy"
                >
                  <td>
                    <button
                      :disabled="busy"
                      :aria-pressed="selected === r.policy"
                      :class="{ active: r.policy === selected }"
                      @click="inspect(r.policy)"
                    >
                      {{ policyName(r.policy) }}
                    </button>
                  </td>
                  <td class="rate">
                    <b>{{ pct(r.rate) }}</b>
                    <div class="bar"><i :style="{ width: r.rate * 100 + '%' }" /></div>
                  </td>
                  <td>{{ pct(r.low) }} – {{ pct(r.high) }}</td>
                  <td>{{ r.clear }}</td>
                  <td>{{ r.failed }}</td>
                  <td>{{ r.limit }}</td>
                  <td v-if="withDraws">
                    {{ r.policy === 'off' ? '—' : r.gained + ' / ' + r.lost }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <small>{{ t(withDraws ? 'explain' : 'static') }}</small>
        </template>
      </template>
    </section>
    <StageEditor
      v-if="editing"
      :job="job"
      :lang="lang"
      @apply="emit('apply', $event)"
      @close="editing = false"
    />
    <template v-else-if="report && row">
      <section class="ga-box" data-stage-breakdown>
        <div class="ga-row">
          <h3>{{ t('breakdown') }}</h3>
          <span class="ga-tag">{{ policyName(row.policy) }}</span>
          <small v-if="withDraws && row.policy !== 'off'" data-stage-averages>
            {{ d('mean') }} {{ Number(row.meanPicks.toFixed(2)) }} · {{ d('refreshes') }}
            {{ Number(row.meanRefreshes.toFixed(2)) }} · {{ t('meanCost') }}
            {{ Number(row.meanSpent.toFixed(2)) }}
            <template v-if="row.targetHits !== undefined">
              · {{ d('targetRate') }} {{ pct(row.targetHits / report.samples) }}</template
            >
          </small>
        </div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t('step') }}</th>
                <th>{{ t('reached') }}</th>
                <th>{{ t('pass') }}</th>
                <th>{{ t('failed') }}</th>
                <th>{{ t('limit') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(s, i) in row.steps" :key="s.id" :data-stage-step="s.id">
                <td>
                  {{ i + 1 }} ·
                  {{
                    steps[i]?.name ??
                    level.events?.find((e) => e.id === steps[i]?.event)?.name ??
                    s.id
                  }}
                </td>
                <td>{{ s.reached }}</td>
                <td>{{ s.clear }}</td>
                <td :class="{ warning: s.failed }">{{ s.failed }}</td>
                <td>{{ s.limit }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="scroll" v-if="row.sources.length">
          <table>
            <thead>
              <tr>
                <th>{{ t('source') }}</th>
                <th>{{ t('draws') }}</th>
                <th>{{ t('missed') }}</th>
                <th>{{ t('offers') }}</th>
                <th>{{ t('picks') }}</th>
                <th>{{ t('empty') }}</th>
                <th>{{ t('skipped') }}</th>
                <th>{{ t('rerolls') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in row.sources" :key="s.source" :data-stage-summary="s.source">
                <td>{{ s.source }}</td>
                <td>{{ s.draws }}</td>
                <td>{{ s.missed }}</td>
                <td>{{ s.offers }}</td>
                <td>{{ s.picks }}</td>
                <td>{{ s.empty }}</td>
                <td>{{ s.skipped }}</td>
                <td>{{ s.refreshes }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="ga-box" v-if="replay" data-stage-replay>
        <div class="ga-row">
          <h3>{{ t('replay') }}</h3>
          <span class="ga-tag">{{ policyName(replay.policy) }}</span>
        </div>
        <div class="ga-fields">
          <label
            >{{ t('sample') }} · {{ policyName(row.policy) }}
            <select
              :value="sample"
              data-stage-sample
              :disabled="busy"
              @change="inspect(selected, Number(($event.target as HTMLSelectElement).value))"
            >
              <option v-for="(s, i) in row.samples" :key="s.seed" :value="i">
                {{ i + 1 }} · {{ s.seed }} · {{ t(s.status) }} · {{ s.last }}
              </option>
            </select>
          </label>
          <button v-if="withDraws" data-stage-manual :disabled="busy" @click="manual()">
            {{ t('follow') }}
          </button>
          <button v-if="withDraws && moves?.length && inOrder" :disabled="busy" @click="useSaved">
            {{ t('saved') }}
          </button>
        </div>
        <small v-if="withDraws && moves?.length && !inOrder">{{ t('incompatible') }}</small>
        <StageReplay :lang="lang" :draft="draft" :replay="replay" :busy="busy" @choose="manual" />
      </section>
    </template>
  </div>
</template>
<style scoped>
.stage {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.stage small {
  color: var(--sim-dim);
  line-height: 1.6;
}
.scroll {
  max-width: 100%;
  max-height: 390px;
  overflow: auto;
}
.stage table {
  border-collapse: collapse;
  width: 100%;
  text-align: end;
  font-size: 13px;
  white-space: nowrap;
}
.stage th,
.stage td {
  padding: 8px 10px;
  text-align: end;
  border-bottom: 1px solid var(--border);
}
.stage th {
  color: var(--sim-dim);
  font-size: 12px;
  font-weight: 500;
  position: sticky;
  top: 0;
  background: var(--bg-panel);
}
.stage :is(td, th):first-child {
  text-align: start;
}
.stage .chosen {
  background: var(--sim-tint);
}
.stage .rate {
  min-width: 93px;
}
.bar {
  height: 4px;
  border-radius: 4px;
  margin-top: 4px;
  background: var(--border);
}
.bar i {
  display: block;
  background: var(--sim-accent);
  border-radius: inherit;
  height: 100%;
}
</style>
