<script setup lang="ts">
import { computed, ref, shallowRef, watch, onBeforeUnmount } from 'vue'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { BattleReport, Options } from '@shared/gameAssets/intl/battle'
import { checkPath, type Movement, type BattleSettings } from '@shared/gameAssets/intl/model'
import { campaignText } from '@renderer/i18n/locales/intlCampaign'
import { downloadFile } from '../../../simulation/editor'
import WorkerApp from './intl.worker?worker'
import type { Score } from './intl.worker'
import IntlAccount from './IntlAccount.vue'
import IntlBattleField from './IntlBattleField.vue'

const props = defineProps<{ project: AnalysisProject; lang: 'zh' | 'en' }>()
const emit = defineEmits<{ change: [Partial<AnalysisProject>] }>()
const tr = (k: keyof typeof campaignText) => campaignText[k][props.lang === 'zh' ? 0 : 1]
const d = computed(() => props.project.intl!)
const spec = computed(() => d.value.settings)
const build = computed(() => props.project.build!)
const stage = computed(() => d.value.campaign.stages.find((s) => s.id === spec.value.stage)!)
const report = shallowRef<BattleReport>(),
  scores = shallowRef<Score[]>([])
const busy = ref(''),
  error = ref(''),
  index = ref(0),
  speed = ref(2),
  playing = ref(false)
const trace = shallowRef<{
  stage: number
  path?: Movement[]
  resolved?: Record<number, number[]>
  landDrops?: Options['landDrops']
  settlement?: Options['settlement']
  extraRevival?: Options['extraRevival']
}>()
const frame = computed(() => report.value?.frames[index.value])
const current = computed(() => report.value?.waves.find((w) => w.id === frame.value?.wave))
const stats = computed(() =>
  Object.entries(report.value?.stats ?? {}).sort((a, b) => b[1].damage - a[1].damage)
)
const sum = computed(() => stats.value.reduce((n, [, s]) => n + s.damage, 0))
const warnings = computed(() => stage.value.waves.filter((w) => w.gap))
let task: Worker | undefined, timer: ReturnType<typeof setInterval> | undefined
function number(n: number | undefined) {
  return (n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
}
function setStart(event: Event) {
  trace.value = undefined
  change({ start: +value(event) })
}
function clearTrace() {
  trace.value = undefined
  run()
}
function status(k: BattleReport['status']) {
  return text(k === 'limit' ? 'limitStatus' : k)
}
function pause() {
  clearInterval(timer)
  playing.value = false
}
function stop() {
  task?.terminate()
  task = undefined
  busy.value = ''
  pause()
}
function run(compare = false, recordWave?: number) {
  stop()
  error.value = ''
  busy.value = tr('loading')
  if (!compare) {
    report.value = undefined
    index.value = 0
  }
  scores.value = []
  const worker = (task = new WorkerApp())
  worker.onerror = (e) => {
    error.value = e.message || 'Worker error'
    stop()
  }
  worker.onmessage = ({ data }) => {
    if (task !== worker) return
    if (data.total) {
      busy.value = data.done + ' / ' + data.total
      return
    }
    stop()
    if (data.error) error.value = data.error
    else if (data.scores) scores.value = data.scores
    else {
      report.value = data.result
      const first = data.result.frames.findIndex(
        (f: { targets: number[][]; outgoing: number[][] }) =>
          f.targets.length >= 3 && f.outgoing.length > 2
      )
      index.value = Math.max(0, first)
    }
  }
  worker.postMessage({
    compare,
    recordWave,
    project: { ...props.project, inventory: undefined, datasets: undefined, levels: undefined },
    ...trace.value
  })
}
watch(
  () => props.project,
  () => {
    if (trace.value?.stage !== spec.value.stage) trace.value = undefined
    run()
  },
  { immediate: true }
)
onBeforeUnmount(stop)
function play() {
  if (playing.value) {
    pause()
    return
  }
  const frames = report.value?.frames
  if (!frames?.length) return
  if (index.value === frames.length - 1) index.value = 0
  playing.value = true
  let time = frames[index.value]!.time,
    last = performance.now()
  timer = setInterval(() => {
    const now = performance.now()
    time += ((now - last) * speed.value) / 1000
    last = now
    while (index.value < frames.length - 1 && frames[index.value + 1]!.time <= time) index.value++
    if (index.value === frames.length - 1) pause()
  }, 40)
}
function stepFrame(delta: number) {
  pause()
  index.value += delta
}
function seek(id: number) {
  if (report.value?.recordWave && id !== report.value.recordWave) {
    if (report.value.waves.find((w) => w.id === id)?.type !== 3) run(false, id)
    return
  }
  pause()
  const i = report.value?.frames.findIndex((f) => f.wave === id) ?? -1
  if (i >= 0) index.value = i
}
function change(part: Partial<BattleSettings>) {
  emit('change', { intl: { ...d.value, settings: { ...spec.value, ...part } } })
}
function pick(id: string) {
  emit('change', { build: { ...build.value, active: id } })
}
const value = (event: Event) => (event.target as HTMLInputElement).value
const checked = (event: Event) => (event.target as HTMLInputElement).checked
const numeric = [
  ['speed', 0, 20, 0.1],
  ['radius', 0, 0.5, 0.005],
  ['aim', 0, 1, 0.01],
  ['fighterStar', 0, 20, 1],
  ['limit', 1, 300, 1]
] as const
function save() {
  if (!report.value) return
  const { frames, ...rest } = report.value
  downloadFile(
    'INTL-' + spec.value.stage + '-' + props.project.seed + '.json',
    JSON.stringify(
      {
        ...rest,
        comparisons: scores.value,
        snapshots: frames.length,
        frames: rest.recordWave !== undefined ? frames : undefined,
        inputs: trace.value
      },
      null,
      2
    )
  )
}
async function load(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > 4 * 1024 * 1024) throw Error('Max 4 MiB')
    const a = JSON.parse(await file.text())
    if (
      a.stage !== spec.value.stage ||
      (!a.path && !a.resolved && !a.landDrops && !a.extraRevival && !a.settlement) ||
      spec.value.start !== 1
    )
      throw Error(
        'Expected {stage, path?, resolved?, landDrops?, extraRevival?, settlement?} · start=1'
      )
    if (a.path) checkPath(a.path)
    if (a.resolved)
      for (const [id, items] of Object.entries(a.resolved)) {
        if (
          !stage.value.waves.some((w) => String(w.id) === id) ||
          !Array.isArray(items) ||
          !items.every(Number.isSafeInteger)
        )
          throw Error('Invalid wave ' + id)
      }
    for (const data of [a.resolved, a.landDrops, a.extraRevival, a.settlement]) {
      if (data !== undefined && (!data || typeof data !== 'object' || Array.isArray(data)))
        throw Error('Invalid replay data')
    }
    for (const key of Object.keys(a.landDrops ?? {})) {
      if (!stage.value.waves.some((w) => String(w.id) === key))
        throw Error('Invalid ground wave ' + key)
    }
    trace.value = {
      stage: a.stage,
      path: a.path,
      resolved: a.resolved,
      landDrops: a.landDrops,
      extraRevival: a.extraRevival,
      settlement: a.settlement
    }
    run()
  } catch (e) {
    error.value = String(e)
  }
}
const text = (s: string) => tr(s as keyof typeof campaignText)
function setNum(k: string, event: Event, min: number, max: number) {
  const v = Number(value(event))
  if (Number.isFinite(v))
    change({ [k]: Math.max(min, Math.min(max, k === 'fighterStar' ? Math.trunc(v) : v)) })
}
const first = computed(() =>
  Object.entries(report.value?.first ?? {})
    .map(([id, n]) => id + ' × ' + n)
    .join(' · ')
)
</script>
<template>
  <div class="ga-dash intl" data-intl-campaign>
    <section class="ga-box">
      <div class="ga-row">
        <strong class="ga-kicker">INTL / {{ tr('title') }}</strong
        ><small>{{ tr('label') }}</small
        ><span class="ga-fill" /><button v-if="busy" @click="stop">
          {{ busy }} · {{ tr('stop') }}</button
        ><button v-else @click="run()">{{ tr('run') }}</button
        ><button :disabled="!report" @click="save">{{ tr('export') }}</button>
      </div>
      <div class="ga-fields">
        <label
          >{{ tr('stage')
          }}<select
            data-intl-stage
            :value="spec.stage"
            @change="change({ stage: +value($event), start: 1 })"
          >
            <option v-for="s in d.campaign.stages" :key="s.id" :value="s.id">
              {{ s.id }} · {{ s.waves.length }} {{ tr('wave') }}
            </option>
          </select></label
        >
        <label
          >{{ tr('start')
          }}<select data-intl-start :value="spec.start" @change="setStart($event)">
            <option v-for="(w, i) in stage.waves" :key="w.id" :value="i + 1">
              {{ i + 1 }} · {{ w.id }}
            </option>
          </select></label
        >
        <label
          >{{ tr('lineup')
          }}<select data-intl-loadout :value="build.active" @change="pick(value($event))">
            <option v-for="l in build.loadouts" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select></label
        >
        <label
          >{{ tr('pilot')
          }}<select
            :value="spec.pilot"
            :disabled="!!trace?.path"
            @change="change({ pilot: value($event) as BattleSettings['pilot'] })"
          >
            <option v-for="k in ['weave', 'track', 'fixed'] as const" :key="k" :value="k">
              {{ tr(k) }}
            </option>
          </select></label
        >
        <label
          >{{ tr('policy')
          }}<select
            :value="spec.policy"
            @change="change({ policy: value($event) as BattleSettings['policy'] })"
          >
            <option v-for="k in ['priority', 'random', 'off'] as const" :key="k" :value="k">
              {{ tr(k) }}
            </option>
          </select></label
        >
      </div>
      <details>
        <summary>{{ tr('params') }} · {{ tr('advanced') }}</summary>
        <div class="ga-fields">
          <label
            >{{ tr('seed')
            }}<input
              type="number"
              :value="project.seed"
              @change="emit('change', { seed: +value($event) >>> 0 })"
          /></label>
          <label v-for="[key, min, max, inc] in numeric" :key="key"
            >{{ tr(key)
            }}<input
              type="number"
              :min="min"
              :max="max"
              :step="inc"
              :value="spec[key] ?? 0"
              @change="setNum(key, $event, min, max)"
          /></label>
          <label
            ><input
              type="checkbox"
              :checked="spec.enhanced"
              @change="change({ enhanced: checked($event) })"
            />{{ tr('extra') }}</label
          >
          <label
            ><input
              type="checkbox"
              :checked="spec.manual"
              @change="change({ manual: checked($event) })"
            />{{ tr('manual') }}</label
          >
        </div>
        <label
          ><input
            data-intl-revive
            type="checkbox"
            :checked="spec.revive"
            @change="change({ revive: checked($event) })"
          />{{ tr('revive') }}</label
        >
        <p>{{ tr('warning') }}</p>
        <p>{{ tr('instructions') }}</p>
        <div class="ga-row">
          <label>{{ tr('replay') }} <input type="file" accept=".json" @change="load" /></label
          ><button v-if="trace" @click="clearTrace()">
            {{ tr('clearPath') }}
          </button>
        </div>
        <p v-for="n in d.weapons.notes" :key="n">{{ n }}</p>
      </details>
      <IntlAccount
        v-if="d.account"
        :project="project"
        :lang="lang"
        @change="emit('change', $event)"
      />
      <small>{{ tr('note') }}</small>
      <strong v-if="spec.start > 1" class="warn">{{ tr('fragment') }}</strong>
      <strong v-if="trace">{{ tr('applied') }}</strong>
      <small v-for="w in warnings" :key="w.id" class="warn"
        >{{ tr('fallback') }} · {{ w.id }} · {{ w.gap }}</small
      >
      <p v-if="error" class="warn" data-intl-error>{{ error }}</p>
    </section>
    <template v-if="report">
      <div class="metrics" data-intl-ready :data-result="report.status">
        <div>
          <small>{{ tr('title') }}</small
          ><b>{{ status(report.status) }}</b>
        </div>
        <div>
          <small>{{ tr('wave') }}</small
          ><b>{{ report.waves.at(-1)?.index }} / {{ stage.waves.length }}</b>
        </div>
        <div>
          <small>{{ tr('time') }}</small
          ><b>{{ number(report.seconds) }} s</b>
        </div>
        <div>
          <small>{{ tr('part') }}</small
          ><b>{{ report.parts }}</b>
        </div>
        <div>
          <small>{{ tr('hp') }}</small
          ><b>{{ number(report.hp) }} / {{ number(report.max) }}</b>
        </div>
      </div>
      <div class="split">
        <section v-if="frame" class="ga-box">
          <div class="ga-row">
            <b># {{ frame.wave }}</b
            ><small>Lv. {{ current?.level }}</small
            ><span class="ga-fill" /><b>{{ number(frame.time) }} s</b>
          </div>
          <IntlBattleField
            :frame="frame"
            :radius="spec.radius"
            :aria-label="tr('title')"
            data-intl-field
          />
          <div class="ga-row">
            <small>HP {{ number(frame.hp) }}</small
            ><progress :value="frame.hp" :max="frame.max" /><small
              >{{ tr('power') }} {{ number(frame.power) }}</small
            >
          </div>
          <div class="ga-row">
            <button class="sim-primary" data-intl-play @click="play">
              {{ tr(playing ? 'pause' : 'play') }}</button
            ><input
              v-model.number="index"
              type="range"
              min="0"
              :aria-label="tr('time')"
              :max="report.frames.length - 1"
              @input="pause"
            /><select v-model.number="speed" :aria-label="tr('speedLabel')">
              <option v-for="n in [1, 2, 4, 8, 16]" :key="n" :value="n">{{ n }}×</option>
            </select>
          </div>
          <div class="ga-row">
            <button
              data-intl-focus
              :disabled="!!busy"
              @click="run(false, report.recordWave ? undefined : frame.wave)"
            >
              {{ tr(report.recordWave ? 'backToAll' : 'byFrame') }}
            </button>
            <template v-if="report.recordWave">
              <button :disabled="!index" @click="stepFrame(-1)">−1</button>
              <button
                data-intl-forward
                :disabled="index >= report.frames.length - 1"
                @click="stepFrame(1)"
              >
                +1
              </button>
              <span data-intl-frame
                >F{{ frame.step }} · {{ tr('damage') }} {{ number(frame.damage) }}</span
              >
            </template>
          </div>
          <small>{{ tr('legend') }}</small>
        </section>
        <section class="ga-box">
          <div class="ga-row">
            <h3>{{ tr('distribution') }}</h3>
            <span class="ga-fill" /><strong>{{ number(sum) }}</strong>
          </div>
          <table>
            <thead>
              <tr>
                <th>{{ tr('source') }}</th>
                <th>{{ tr('shots') }}</th>
                <th>{{ tr('crit') }}</th>
                <th>{{ tr('damage') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="[slot, s] in stats" :key="slot" :data-intl-slot="slot">
                <td>{{ text(slot) }}</td>
                <td>{{ number(s.shots) }} / {{ number(s.hits) }}</td>
                <td>{{ s.critical }}</td>
                <td class="bar" :style="{ '--fill': (s.damage / Math.max(1, sum)) * 100 + '%' }">
                  {{ number(s.damage) }}
                </td>
              </tr>
            </tbody>
          </table>
          <div class="metrics mini">
            <div
              v-for="[key, n] in [
                ['enemy', report.bullets],
                ['contact', report.contacts],
                ['casts', report.casts],
                ['cost', report.entry],
                ['stars', report.inventory[1]],
                ['reward', report.inventory[6]],
                ['exp', report.inventory[36]],
                ['level', report.waves.at(-1)?.level],
                ['landKills', report.landKills],
                ['landSpawns', report.landSpawns],
                ['transitionFrames', report.scene.transitionFrames],
                ['burnDamage', report.burnDamage],
                ['surprise', report.surprise],
                ['revivals', report.revivals],
                ['suction', report.suction],
                ['collected', report.pickups.collected],
                ['missed', report.pickups.lost + report.pickups.pending]
              ]"
              :key="String(key)"
            >
              <small>{{ text(String(key)) }}</small
              ><b>{{ number(Number(n ?? 0)) }}</b>
            </div>
          </div>
          <small>{{ tr('ranges') }}</small>
          <small v-if="report.settlement" data-intl-settlement
            >{{ tr('provisional') }} · {{ tr('stars') }} {{ number(report.settlement.items[1]) }} ·
            {{ tr('fixedGrants') }}
            {{
              Object.entries(report.settlement.fixed)
                .map(([id, n]) => id + ' × ' + n)
                .join(' · ') || '—'
            }}</small
          >
          <small v-if="report.pendingAccount.length" class="warn"
            >{{ tr('invalid') }} · {{ report.pendingAccount.join(' · ') }}</small
          >
          <small>{{ tr('first') }} · {{ first || '—' }}</small>
          <small v-if="report.unapplied.length" class="warn"
            >{{ tr('invalid') }} · {{ report.unapplied.join(', ') }}</small
          >
          <div class="ga-row">
            <button :disabled="!!busy" data-intl-compare @click="run(true)">
              {{ tr('compare') }}</button
            ><small v-if="busy">{{ busy }}</small>
          </div>
        </section>
      </div>
      <section v-if="scores.length" class="ga-box scroll">
        <small>{{ tr('summary') }}</small>
        <table>
          <thead>
            <tr>
              <th>{{ tr('lineup') }}</th>
              <th>{{ tr('n') }}</th>
              <th>{{ tr('bounds') }}</th>
              <th>{{ tr('avg') }}</th>
              <th>{{ tr('caps') }}</th>
              <th>{{ tr('time') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in scores" :key="a.id" data-intl-score>
              <td>
                <button @click="pick(a.id)">{{ a.name }}</button>
              </td>
              <td>{{ a.complete }} / 8</td>
              <td>{{ Math.round(a.min * 100) }}–{{ Math.round(a.max * 100) }}%</td>
              <td>{{ number(a.waves) }}</td>
              <td>{{ a.limited }}</td>
              <td>{{ number(a.seconds) }} s</td>
            </tr>
          </tbody>
        </table>
      </section>
      <section class="ga-box scroll">
        <div class="ga-row">
          <h3>{{ tr('log') }}</h3>
          <small>{{ tr('timeline') }}</small>
        </div>
        <table>
          <thead>
            <tr>
              <th>{{ tr('wave') }}</th>
              <th>{{ tr('group') }}</th>
              <th>{{ tr('time') }}</th>
              <th>{{ tr('part') }}</th>
              <th>{{ tr('damage') }}</th>
              <th>{{ tr('taken') }}</th>
              <th>HP</th>
              <th>{{ tr('skills') }}</th>
              <th>{{ tr('details') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="w in report.waves"
              :key="w.id"
              :class="{ active: frame?.wave === w.id }"
              :data-intl-wave="w.id"
            >
              <td>
                <button @click="seek(w.id)">{{ w.index }} · {{ w.id }}</button>
              </td>
              <td>{{ w.group.join(' / ') || '—' }}</td>
              <td>{{ number(w.seconds) }} s</td>
              <td>{{ w.parts }}</td>
              <td>{{ number(w.output) }}</td>
              <td>{{ number(w.taken) }}</td>
              <td>{{ number(w.hp) }}</td>
              <td>
                <span
                  v-for="c in w.cards"
                  :key="c.selected"
                  :class="{ warn: !c.applied }"
                  :title="c.offer.join(' / ')"
                  >{{ c.selected }}
                </span>
              </td>
              <td>
                <small>{{
                  Object.entries(w.items)
                    .map(([k, v]) => k + '×' + v)
                    .join(' · ')
                }}</small>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </div>
</template>
<style scoped>
.intl {
  font-variant-numeric: tabular-nums;
}
.split {
  display: grid;
  grid-template-columns: minmax(290px, 0.72fr) minmax(410px, 1.28fr);
  gap: 14px;
}
.intl .ga-fields,
.intl .ga-row {
  flex-wrap: wrap;
}
.intl input[type='range'],
progress {
  flex: 1;
  min-width: 45px;
  accent-color: var(--sim-accent);
}
.intl .ga-fields label {
  display: grid;
  gap: 6px;
  color: var(--sim-dim);
  font-size: 12px;
  flex: auto;
}
.intl input[type='number'] {
  max-width: 130px;
}
.intl .metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
  gap: 10px;
}
.metrics div {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  padding: 14px;
  border-radius: 10px;
}
.metrics b {
  display: block;
  font-size: 18px;
  margin-top: 3px;
  font-weight: 620;
}
.metrics.mini {
  grid-template-columns: repeat(4, 1fr);
}
.metrics.mini div {
  padding: 9px;
}
.metrics.mini b {
  font-size: 15px;
}
.intl table {
  border-collapse: collapse;
  font-size: 12px;
  width: 100%;
  white-space: nowrap;
}
.intl th,
.intl td {
  text-align: right;
  padding: 8px;
  border-bottom: 1px solid var(--border);
}
.intl th {
  color: var(--sim-dim);
  font-weight: 500;
}
.intl td:first-child,
.intl th:first-child {
  text-align: left;
}
.intl .bar {
  background: linear-gradient(to right, var(--sim-tint) var(--fill), transparent var(--fill));
  font-weight: 600;
}
.intl :is(.scroll, .split section) {
  overflow: auto;
}
.intl tr.active {
  background: var(--sim-tint);
}
.intl .warn {
  color: var(--sim-warn);
}
.intl summary {
  cursor: pointer;
  color: var(--sim-accent);
}
.intl details[open] summary {
  margin-bottom: 10px;
}
@container gameanalysis (max-width:820px) {
  .split {
    grid-template-columns: 1fr;
  }
  .metrics.mini {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
