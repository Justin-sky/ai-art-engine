<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, toRaw, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Level } from '@shared/gameAssets/levels/types'
import { levelValues, trialProject } from '@shared/gameAssets/levels/processInputs'
import type { DraftConfig, DraftRun, DraftPolicy } from '@shared/gameAssets/draft/types'
import type { DraftJob, DraftReport } from '@shared/gameAssets/draft/analysis'
import { draftText, effectText, pct, type DraftText } from '@renderer/i18n/locales/draft'
import { draftPresentation } from './adapters/draft'
import { playAdapter } from '@shared/gameAssets/adapters/play'
import { downloadFile } from '../simulation/editor'
import DraftWorker from './draft.worker?worker'

const props = defineProps<{
  draft: DraftConfig
  run: DraftRun
  project: AnalysisProject
  level: Level
  lang: Lang
  loadout: string
}>()
const t = (k: DraftText) => draftText(k, props.lang)
const samples = ref(64)
const busy = ref(false),
  progress = ref(0),
  error = ref('')
const report = shallowRef<DraftReport>()
const policy = ref<DraftPolicy>('priority')
const query = ref(''),
  page = ref(0)
const columns = {
  appearanceRate: 'seen',
  pickRate: 'taken',
  conversion: 'conversion',
  together: 'together'
} as const
const sort = ref<keyof typeof columns>('pickRate')
const size = 15
const cards = computed(() => new Map(props.draft.cards.map((c) => [c.id, c])))
const focus = computed(() => report.value?.stats.find((r) => r.policy === policy.value))
const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  const key = sort.value
  return (focus.value?.cards ?? [])
    .filter((r) => {
      const c = cards.value.get(r.id)!
      return !q || [c.id, c.name, ...(c.tags ?? [])].join(' ').toLowerCase().includes(q)
    })
    .sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1) || b.offers - a.offers)
})
const fmt = (n: number) => Number(n.toFixed(2))
const rate = (n: number) => pct(n / samples.value) + ' (' + n + '/' + samples.value + ')'
const style = computed(() => draftPresentation(props.draft.mode))
const metric = computed(() => style.value.metric?.(props.lang) ?? t('process'))
const battle = computed(() => {
  if (props.draft.simulation) return true
  const adapter = playAdapter(props.draft.mode)
  return (
    adapter?.draftTarget &&
    adapter.trial?.model === props.project.numerical.id &&
    adapter.trial.available(props.level)
  )
})
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}
onBeforeUnmount(stop)
watch([policy, sort, query], () => (page.value = 0))
watch(
  [
    () => props.draft,
    () => props.run,
    () => props.project,
    () => props.level,
    () => props.loadout,
    samples
  ],
  () => {
    stop()
    report.value = undefined
    error.value = ''
    if (!props.run.target && sort.value === 'together') sort.value = 'pickRate'
  }
)
function compare() {
  stop()
  report.value = undefined
  progress.value = 0
  error.value = ''
  busy.value = true
  policy.value = 'priority'
  page.value = 0
  try {
    const app = new DraftWorker()
    worker = app
    app.onmessage = ({ data }) => {
      if (app !== worker) return
      if (data.total) {
        progress.value = data.done / data.total
        return
      }
      report.value = data.report
      error.value = data.error ?? ''
      stop()
    }
    app.onerror = (e) => {
      if (app !== worker) return
      error.value = e.message || 'Worker error'
      stop()
    }
    const job: DraftJob = {
      draft: toRaw(props.draft),
      run: toRaw(props.run),
      samples: samples.value
    }
    if (battle.value) {
      const project = trialProject(toRaw(props.project), props.lang)
      if (project.build) project.build = { ...project.build, active: props.loadout }
      const level = toRaw(props.level)
      job.battle = { project, level: { id: level.id, ...levelValues(level), trial: level.trial } }
    }
    app.postMessage(job)
  } catch (e) {
    error.value = String(e)
    stop()
  }
}
function save() {
  downloadFile(
    'draft-statistics.json',
    JSON.stringify(
      {
        level: props.level.id,
        loadout: props.loadout,
        draft: props.draft,
        run: props.run,
        samples: samples.value,
        report: report.value
      },
      null,
      2
    )
  )
}
</script>
<template>
  <div class="ga-stack">
    <section class="ga-box">
      <div class="ga-row">
        <label
          >{{ t('samples')
          }}<select v-model.number="samples" data-draft-samples>
            <option v-for="n in [32, 64, 128, 256, 512, 1024]" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <button v-if="!busy" class="sim-primary" data-draft-compare @click="compare">
          {{ t('start') }}
        </button>
        <template v-else
          ><button @click="stop">{{ t('stop') }}</button><progress :value="progress" max="1" />{{
            pct(progress)
          }}</template
        >
        <span class="ga-fill" />
        <button v-if="report" @click="save">↓ {{ t('exportStats') }}</button>
      </div>
      <p v-if="error" class="warning" role="alert">{{ error }}</p>
      <p v-if="report?.warning" class="warning">{{ report.warning }}</p>
      <small>{{
        battle && !report?.warning ? (style.metricNote?.(lang) ?? t('processNote')) : t('noBattle')
      }}</small>
      <small v-if="draft.simulation" data-draft-bindings>
        {{ draft.simulation.process }} ·
        {{
          Object.entries(draft.simulation.inputs)
            .map(([effect, input]) => effect + ' → ' + input)
            .join(' · ')
        }}
        <template v-for="(input, field) in draft.simulation.level" :key="field">
          · {{ field }} → {{ input }}
        </template>
      </small>
      <div v-if="report" class="ga-stack" data-draft-results>
        <div v-if="report.comparison" class="ga-row">
          <strong>{{ metric }} · {{ t('baseline') }} {{ rate(report.comparison.baseline) }}</strong>
        </div>
        <div class="policies">
          <article v-for="r in report.stats" :key="r.policy">
            <h3>{{ t(r.policy) }}</h3>
            <template v-if="report.comparison">
              <div>
                {{ metric }} <b>{{ rate(report.comparison.wins[r.policy] ?? 0) }}</b>
              </div>
              <div class="meter">
                <i :style="{ width: pct((report.comparison.wins[r.policy] ?? 0) / samples) }" /><em
                  :style="{ left: pct(report.comparison.baseline / samples) }"
                />
              </div>
            </template>
            <template v-if="r.targetRate != null">
              <div>
                {{ t('targetRate') }} <b>{{ pct(r.targetRate) }}</b>
              </div>
              <div class="meter target"><i :style="{ width: pct(r.targetRate) }" /></div>
            </template>
            <div>
              {{ t('mean') }} <b>{{ fmt(r.meanPicks) }}</b>
            </div>
            <div>
              {{ t('refreshes') }} <b>{{ fmt(r.meanRefreshes) }}</b>
            </div>
            <div>
              {{ t('spent') }} <b>{{ fmt(r.meanSpent) }}</b>
            </div>
            <div>
              {{ t('omitted') }} <b>{{ fmt(r.meanSkipped) }}</b>
            </div>
            <small
              >{{ t('meanEffects') }} · {{ effectText(r.effects, lang, style) || t('none') }}</small
            >
          </article>
        </div>
        <small>{{ t('statNote') }}</small>
      </div>
    </section>
    <section v-if="report && focus" class="ga-box">
      <h3>{{ t('cardStats') }}</h3>
      <div class="ga-fields">
        <label
          >{{ t('selectedPolicy')
          }}<select v-model="policy">
            <option v-for="r in report.stats" :key="r.policy" :value="r.policy">
              {{ t(r.policy) }}
            </option>
          </select></label
        >
        <label
          >{{ t('rankBy')
          }}<select v-model="sort">
            <option
              v-for="(key, id) in columns"
              :key="id"
              :value="id"
              :disabled="id === 'together' && !run.target"
            >
              {{ t(key) }}
            </option>
          </select></label
        >
        <label>{{ t('find') }}<input v-model="query" type="search" /></label>
      </div>
      <small>{{ t('rateNote') }} {{ run.target ? t('jointNote') : '' }}</small>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t('id') }}</th>
              <th>{{ t('seen') }}</th>
              <th>{{ t('taken') }}</th>
              <th>{{ t('conversion') }}</th>
              <th v-if="run.target">{{ t('together') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in rows.slice(page, page + size)"
              :key="r.id"
              :class="{ focus: r.id === run.target }"
            >
              <td>{{ cards.get(r.id)?.name ?? r.id }}</td>
              <td>
                {{ pct(r.appearanceRate) }}
                <div class="meter"><i :style="{ width: pct(r.appearanceRate) }" /></div>
              </td>
              <td>
                {{ pct(r.pickRate) }}
                <div class="meter target"><i :style="{ width: pct(r.pickRate) }" /></div>
              </td>
              <td>
                {{ r.picks }} / {{ r.offers }} ·
                {{ r.conversion == null ? '—' : pct(r.conversion) }}
              </td>
              <td v-if="run.target">{{ pct((r.together ?? 0) / samples) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="ga-row">
        <button :disabled="!page" @click="page -= size">{{ t('pre') }}</button>
        {{ rows.length ? page + 1 : 0 }}–{{ Math.min(page + size, rows.length) }} /
        {{ rows.length }}
        <button :disabled="page + size >= rows.length" @click="page += size">
          {{ t('next') }}
        </button>
      </div>
    </section>
  </div>
</template>
<style scoped>
.policies {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(205px, 100%), 1fr));
  gap: 10px;
}
.policies article {
  border: 1px solid var(--border);
  padding: 14px;
  border-radius: 10px;
  background: var(--bg-input);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
}
article b {
  float: right;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.meter {
  position: relative;
  background: var(--sim-tint);
  height: 6px;
  border-radius: 4px;
}
.meter i {
  display: block;
  height: 100%;
  background: var(--sim-accent);
  border-radius: 4px;
}
.meter em {
  position: absolute;
  top: -3px;
  bottom: -3px;
  border-left: 2px solid var(--text);
}
.target i {
  background: #d89838;
}
.scroll {
  overflow: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  white-space: nowrap;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 9px 8px;
  border-bottom: 1px solid var(--border);
  text-align: start;
}
td:first-child {
  white-space: normal;
  min-width: 120px;
}
td .meter {
  margin-top: 4px;
  min-width: 70px;
}
.focus {
  background: var(--sim-tint);
}
</style>
