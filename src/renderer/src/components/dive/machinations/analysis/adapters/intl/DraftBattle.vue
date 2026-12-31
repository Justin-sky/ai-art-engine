<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { Level } from '@shared/gameAssets/levels/types'
import type { BattleReport } from '@shared/gameAssets/intl/battle'
import { battleMoves } from '@shared/gameAssets/intl/draftCampaign'
import type { DraftConfig, DraftRun, DraftMove } from '@shared/gameAssets/draft/types'
import type {
  DraftBattleJob,
  DraftBattleReport,
  ReplayPolicy
} from '@shared/gameAssets/intl/draftCampaign'
import { trialProject } from '@shared/gameAssets/levels/processInputs'
import { draftBattleText } from '@renderer/i18n/locales/intlDraftBattle'
import { campaignText } from '@renderer/i18n/locales/intlCampaign'
import { draftText, type DraftText } from '@renderer/i18n/locales/draft'
import { downloadFile } from '../../../simulation/editor'
import DraftWorker from './draftBattle.worker?worker'
import type { BattleRequest } from './draftBattle.worker'
import DraftBattleReplay from './DraftBattleReplay.vue'
import DraftBattleStats from './DraftBattleStats.vue'

const props = defineProps<{
  draft: DraftConfig
  project: AnalysisProject
  level: Level
  lang: Lang
  loadout: string
  run: DraftRun
  moves: DraftMove[]
  active: boolean
}>()
const t = (k: keyof typeof draftBattleText) => draftBattleText[k][props.lang === 'zh' ? 0 : 1]
const c = (k: keyof typeof campaignText) => campaignText[k][props.lang === 'zh' ? 0 : 1]
const d = (k: DraftText) => draftText(k, props.lang)
const policyName = (p: ReplayPolicy) =>
  p === 'off' ? t('skip') : p === 'manual' ? t('manual') : d(p)
const stage = computed(() =>
  props.project.intl?.campaign.stages.find((s) => String(s.id) === props.level.id)
)
const reason = computed(() =>
  !props.project.intl ||
  !props.project.build ||
  props.draft.mode !== 'intl' ||
  props.project.numerical.id !== 'flight_main_gun'
    ? t('noModel')
    : !stage.value
      ? t('noStage')
      : ''
)
const gaps = computed(() => stage.value?.waves.filter((w) => w.gap).map((w) => w.id) ?? [])
const options = ref({ ...props.project.intl?.settings })
const fields = [
  ['speed', 0, 20, 0.1],
  ['radius', 0, 0.5, 0.005],
  ['aim', 0, 1, 0.01],
  ['limit', 1, 300, 1]
] as const
const samples = ref(32)
const policy = ref<ReplayPolicy>(props.moves.length ? 'manual' : 'priority')
const report = shallowRef<DraftBattleReport>()
const replay = shallowRef<BattleReport>()
const replayPolicy = ref<ReplayPolicy>('priority')
const panel = ref<'single' | 'batch'>('single')
const busy = ref(false),
  done = ref(0),
  total = ref(0),
  error = ref('')
const section = ref<HTMLElement>()
const cards = computed(() => replay.value?.waves.flatMap((w) => w.cards) ?? [])
const decisions = computed(() => replay.value?.waves.flatMap((w) => w.drafts ?? []) ?? [])
const choiceCounts = computed(() => {
  const surprises = decisions.value.filter((d) => d.source === 'surprise').length
  return [decisions.value.length - surprises, surprises, cards.value.length].join(' · ')
})
const unresolved = computed(() => [
  ...new Set([
    ...(replay.value?.unapplied ?? []),
    ...cards.value.filter((c) => !c.applied).map((c) => c.selected)
  ])
])
const loadoutName = computed(
  () => props.project.build?.loadouts.find((v) => v.id === props.loadout)?.name
)
let worker: Worker | undefined
function stop() {
  worker?.terminate()
  worker = undefined
  busy.value = false
}
function invalidate() {
  stop()
  report.value = undefined
  replay.value = undefined
  error.value = ''
  if (policy.value === 'tag' && !props.run.tag) policy.value = 'priority'
  if (policy.value === 'manual' && !props.moves.length) policy.value = 'priority'
}
watch(
  [() => props.draft, () => props.run, () => props.project, () => props.level, () => props.loadout],
  invalidate
)
watch(options, invalidate, { deep: true })
watch(samples, () => {
  stop()
  report.value = undefined
})
watch(
  () => props.moves,
  (moves) => {
    if (busy.value && panel.value === 'single' && replayPolicy.value === 'manual') stop()
    if (policy.value === 'manual' || replayPolicy.value === 'manual') replay.value = undefined
    if (policy.value === 'manual' && !moves.length) policy.value = 'priority'
    if (moves.length) policy.value = 'manual'
  }
)
function cancel() {
  stop()
  error.value = t('cancelled')
}
function start(choice?: ReplayPolicy, seed = props.run.seed) {
  if (reason.value) return
  stop()
  error.value = ''
  busy.value = true
  done.value = 0
  total.value = 0
  panel.value = choice ? 'single' : 'batch'
  if (choice) {
    policy.value = choice
    replayPolicy.value = choice
    replay.value = undefined
  } else report.value = undefined
  try {
    const task = (worker = new DraftWorker())
    task.onmessage = ({ data }) => {
      if (worker !== task) return
      if (data.total) {
        done.value = data.done
        total.value = data.total
        return
      }
      stop()
      if (data.error) error.value = data.error
      else if (choice) replay.value = data.replay
      else report.value = data.report
    }
    task.onerror = (e) => {
      if (worker !== task) return
      error.value = e.message || 'Worker error'
      stop()
    }
    const p = toRaw(props.project)
    const { numerical, build } = trialProject(p, props.lang)
    const intl = { ...p.intl!, settings: { ...p.intl!.settings, ...toRaw(options.value) } }
    const battleJob: DraftBattleJob = {
      project: { numerical, build, intl, seed: p.seed },
      stage: props.level.id,
      loadout: props.loadout,
      draft: toRaw(props.draft),
      run: toRaw(props.run),
      samples: samples.value,
      moves: choice === 'manual' ? JSON.parse(JSON.stringify(props.moves)) : undefined
    }
    task.postMessage({
      battleJob,
      replay: choice ? { policy: choice, seed } : undefined
    } satisfies BattleRequest)
  } catch (e) {
    error.value = String(e)
    stop()
  }
}
function inspect(p: ReplayPolicy, seed: number) {
  start(p, seed)
  section.value?.scrollIntoView({ block: 'start' })
}
function save() {
  const single = panel.value === 'single'
  const data = {
    schema: 'draft-battle@1',
    stage: props.level.id,
    loadout: props.loadout,
    run: props.run,
    draft: props.draft,
    policy: single ? replayPolicy.value : undefined,
    moves: single && replayPolicy.value === 'manual' ? props.moves : undefined,
    events: single && replay.value ? battleMoves(replay.value) : undefined,
    result: single ? replay.value : report.value
  }
  downloadFile('stage-' + props.level.id + '-' + panel.value + '.json', JSON.stringify(data))
}
onMounted(() => {
  if (props.active) start(policy.value)
})
onBeforeUnmount(stop)
</script>
<template>
  <div class="ga-stack" ref="section" data-draft-battle>
    <div v-if="reason" class="ga-box">
      <p>{{ reason }}</p>
    </div>
    <template v-else-if="stage">
      <section class="ga-box controls">
        <div class="ga-row">
          <h3>{{ d('battle') }} · {{ stage.id }}</h3>
          <span class="ga-tag">{{ stage.waves.length }} {{ c('wave') }}</span>
          <small
            >{{ loadoutName }} · {{ c(options.pilot!) }} · {{ options.limit }} s /
            {{ c('wave') }}</small
          >
          <span class="ga-fill" />
          <button
            v-if="!busy && (panel === 'single' ? replay : report)"
            data-draft-battle-export
            @click="save"
          >
            ↓ {{ t('saved') }}
          </button>
        </div>
        <div class="ga-fields actions">
          <label
            >{{ d('policy')
            }}<select v-model="policy" data-draft-battle-policy :disabled="busy">
              <option value="priority">{{ d('priority') }}</option>
              <option value="random">{{ d('random') }}</option>
              <option v-if="run.tag" value="tag">{{ d('tag') }}</option>
              <option value="off">{{ t('skip') }}</option>
              <option v-if="moves.length" value="manual">
                {{ t('manual') }} · {{ moves.length }}
              </option>
            </select></label
          >
          <button :disabled="busy" data-draft-battle-run @click="start(policy)">
            {{ t('simulate') }}
          </button>
          <label
            >{{ t('samples')
            }}<select v-model.number="samples" data-draft-battle-samples :disabled="busy">
              <option v-for="n in [4, 8, 16, 32, 64, 128]" :key="n" :value="n">{{ n }}</option>
            </select></label
          >
          <button class="sim-primary" :disabled="busy" data-draft-battle-compare @click="start()">
            {{ t('compare') }}
          </button>
        </div>
        <small>{{ t('explain') }} {{ policy === 'manual' ? t('manualHint') : '' }}</small>
        <details>
          <summary>{{ t('more') }}</summary>
          <div class="ga-fields">
            <label
              >{{ c('pilot')
              }}<select v-model="options.pilot" data-draft-battle-pilot>
                <option v-for="key in ['weave', 'track', 'fixed'] as const" :key="key" :value="key">
                  {{ c(key) }}
                </option>
              </select></label
            >
            <label v-for="[k, min, max, step] in fields" :key="k"
              >{{ c(k)
              }}<input
                type="number"
                v-model.number.lazy="options[k]"
                :min="min"
                :max="max"
                :step="step"
                :data-battle-input="k"
            /></label>
          </div>
          <div class="ga-row">
            <label class="ga-check"
              ><input type="checkbox" v-model="options.enhanced" />{{ c('extra') }}</label
            ><label class="ga-check"
              ><input type="checkbox" v-model="options.manual" />{{ c('manual') }}</label
            >
          </div>
          <p>{{ c('note') }} {{ c('warning') }}</p>
          <p>{{ t('caveats') }}</p>
        </details>
        <p class="warning" v-if="gaps.length">{{ t('fallback') }} · {{ gaps.join(', ') }}</p>
        <div v-if="busy" class="ga-row" role="status" data-draft-battle-busy>
          <span>{{ t('replaying') }}</span
          ><progress v-if="total" :value="done" :max="total" /><span v-if="total"
            >{{ done }} / {{ total }}</span
          ><button data-draft-battle-stop @click="cancel">{{ d('stop') }}</button>
        </div>
        <p v-if="error" role="alert" class="warning" data-draft-battle-error>{{ error }}</p>
        <div v-if="!busy && (report || replay)" class="ga-row">
          <button
            v-if="replay"
            :aria-pressed="panel === 'single'"
            :class="{ active: panel === 'single' }"
            @click="panel = 'single'"
          >
            {{ t('single') }} · {{ policyName(replayPolicy) }} · {{ d('seed') }} {{ replay.seed }}
          </button>
          <button
            v-if="report"
            :aria-pressed="panel === 'batch'"
            :class="{ active: panel === 'batch' }"
            data-draft-battle-back
            @click="panel = 'batch'"
          >
            {{ t('batch') }} · {{ report.samples }} × {{ report.rows.length }}
          </button>
          <span class="ga-fill" /><small>{{ c('label') }}</small>
        </div>
      </section>
      <template v-if="panel === 'single' && replay">
        <div class="ga-box overview" :data-battle-status="replay.status">
          <div>
            <small>{{ d('battle') }}</small
            ><b :class="replay.status === 'clear' ? 'linked' : 'warning'">{{
              c(replay.status === 'limit' ? 'limitStatus' : replay.status)
            }}</b>
          </div>
          <div>
            <small>{{ t('cleared') }}</small
            ><b
              >{{ replay.waves.filter((w) => w.status === 'clear').length }} /
              {{ stage.waves.length }}</b
            >
          </div>
          <div>
            <small>{{ t('choiceCounts') }}</small>
            <b data-draft-battle-counts>{{ choiceCounts }}</b>
          </div>
          <div>
            <small>{{ t('weapons') }}</small
            ><b>{{ cards.filter((v) => v.weapon).length }}</b>
          </div>
          <div>
            <small>{{ t('refreshed') }}</small
            ><b>{{ Number((decisions.at(-1)?.spent ?? 0).toFixed(4)) }}</b>
          </div>
          <div>
            <small>{{ c('casts') }}</small
            ><b data-draft-battle-casts>{{ replay.casts }}</b>
          </div>
          <div>
            <small>{{ c('enemy') }} · {{ c('contact') }}</small
            ><b>{{ replay.bullets }} · {{ replay.contacts }}</b>
          </div>
          <div>
            <small>{{ c('hp') }}</small
            ><b>{{ Math.round(replay.hp) }} / {{ Math.round(replay.max) }}</b>
          </div>
        </div>
        <small v-if="unresolved.length" class="warning"
          >{{ t('unresolved') }} · {{ unresolved.join(', ') }}</small
        >
        <DraftBattleReplay v-if="active" :report="replay" :draft="draft" :lang="lang" />
      </template>
      <div class="ga-stack" v-if="report" v-show="panel === 'batch'">
        <small>{{ t('sampleHint') }}</small>
        <DraftBattleStats :report="report" :lang="lang" :run="run" @replay="inspect" />
      </div>
    </template>
  </div>
</template>
<style scoped>
.controls summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--sim-dim);
}
.controls details > * + * {
  margin-top: 10px;
}
.ga .controls .actions button {
  flex: 0 1 auto;
  min-height: 32px;
}
.ga .overview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(110px, 100%), 1fr));
  gap: 12px;
  padding: 14px;
}
.overview b {
  display: block;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.overview div {
  min-width: 0;
}
</style>
