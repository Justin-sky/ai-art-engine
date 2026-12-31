<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Level, LevelSimulation } from '@shared/gameAssets/levels/types'
import { stageText } from '@renderer/i18n/locales/levelStage'
import StagePanel from './StagePanel.vue'
import type { StageDefaults } from '@shared/gameAssets/levels/stage'
import type { DraftConfig, DraftMove, DraftPolicy, DraftRun } from '@shared/gameAssets/draft/types'
import { autoDraft, draftTrace, canPick } from '@shared/gameAssets/draft/kernel'
import { draftLimits } from '@shared/gameAssets/draft/validate'
import { draftText, effectText, type DraftText } from '@renderer/i18n/locales/draft'
import { downloadFile } from '../simulation/editor'
import DraftEditor from './DraftEditor.vue'
import DraftHistory from './DraftHistory.vue'
import DraftPool from './DraftPool.vue'
import DraftCompare from './DraftCompare.vue'
import { draftPresentation } from './adapters/draft'
import { playAdapter } from '@shared/gameAssets/adapters/play'

const props = defineProps<{
  draft: DraftConfig
  project: AnalysisProject
  level: Level
  lang: Lang
  initialBattle?: boolean
  defaults?: StageDefaults
  visible: boolean
}>()
const emit = defineEmits<{
  apply: [draft: DraftConfig]
  battle: [open: boolean]
  simulation: [model: LevelSimulation, draft: DraftConfig]
}>()
const t = (k: DraftText) => draftText(k, props.lang)
const initial = props.draft
const style = draftPresentation(initial.mode)
const genericStage = computed(() => !!props.level.simulation || !style.battle)
const tabs = ['manual', 'pool', 'route', 'compare', 'battle'] as const
const tab = ref<(typeof tabs)[number]>(props.initialBattle ? 'battle' : 'manual')
watch(
  () => props.initialBattle,
  (open) => {
    if (open) tab.value = 'battle'
  }
)
const visitedBattle = ref(tab.value === 'battle')
watch(tab, (v) => {
  if (v === 'battle') visitedBattle.value = true
  emit('battle', v === 'battle')
})
const editing = ref(false)
const basePool =
  initial.stagePools && Object.hasOwn(initial.stagePools, props.level.id)
    ? initial.stagePools[props.level.id]
    : initial.defaultPool
const pool = ref(basePool ?? '')
const poolSize = computed(() => initial.pools[pool.value]?.length ?? 0)
const rounds = ref(poolSize.value)
const loadout = ref(props.project.build?.active ?? '')
const picks = computed(
  () => props.project.build?.loadouts.find((v) => v.id === loadout.value)?.picks ?? {}
)
const offer = ref(initial.offer),
  take = ref(initial.take),
  seed = ref(props.project.seed)
const config = computed<DraftConfig>(() => {
  if (offer.value === initial.offer && take.value === initial.take && pool.value === basePool)
    return initial
  return {
    ...initial,
    offer: offer.value,
    take: take.value,
    evidence: 'assumed',
    ...(pool.value && pool.value !== basePool
      ? { stagePools: { ...initial.stagePools, [props.level.id]: pool.value } }
      : {})
  }
})
const cards = new Map(initial.cards.map((c) => [c.id, c]))
const tags = Array.from(new Set(initial.cards.flatMap((c) => c.tags ?? [])))
const tag = ref(
  props.defaults
    ? (props.defaults.tag ?? '')
    : style.preferredTag && tags.includes(style.preferredTag)
      ? style.preferredTag
      : (tags[0] ?? '')
)
const target = ref(props.defaults?.target ?? '')
const policy = ref<DraftPolicy>('priority')
const autoRefresh = ref<NonNullable<DraftRun['refresh']>>(props.defaults?.refresh ?? 'never')
const name = (id: string) => cards.get(id)?.name ?? id
const label = (key: string) => style.label(key, props.lang)
const format = (v?: Record<string, number>) => effectText(v, props.lang, style) || t('none')
const moves = shallowRef<DraftMove[]>([])
const refresh = ref(0)
const chosen = ref<string[]>([])
const error = ref('')
const run = computed<DraftRun>(() => ({
  seed: seed.value,
  pool: pool.value,
  rounds: rounds.value,
  fighter: picks.value.fighter?.[0],
  equipment: Object.values(picks.value)
    .flat()
    .filter((k) => style.equipment?.(k) ?? true),
  tag: tag.value || undefined,
  target: target.value || undefined,
  refresh: autoRefresh.value
}))
// Full-stage timing comes from the level plan. A shorter standalone preview
// must not silently drop a later reward or invalidate an otherwise valid stage.
const stageRun = computed(() => ({ ...run.value, rounds: poolSize.value }))
function reset() {
  moves.value = []
  refresh.value = 0
  chosen.value = []
  error.value = ''
}
watch(poolSize, (n) => (rounds.value = n))
watch(offer, (n) => (take.value = Math.min(take.value, n)))
watch([pool, seed, loadout, offer, take, rounds], reset, { flush: 'sync' })
watch([tag, target], () => {
  if (
    (autoRefresh.value === 'target' && !target.value) ||
    (autoRefresh.value === 'tag' && !tag.value)
  )
    autoRefresh.value = 'never'
  if (!tag.value && policy.value === 'tag') policy.value = 'priority'
})
const status = computed(() => {
  if (!pool.value) return {}
  try {
    return { trace: draftTrace(config.value, run.value, moves.value, refresh.value) }
  } catch (e) {
    return { error: String(e) }
  }
})
const trace = computed(() => status.value.trace)
const current = computed(() => trace.value?.current)
const step = computed(() => current.value ?? trace.value?.steps.at(-1))
if (!props.defaults) target.value = current.value?.offer[0] ?? ''
const options = computed(() => {
  const s = current.value
  if (!s) return []
  const weights = new Map(initial.groups[s.group])
  return s.offer.map((id) => ({
    card: cards.get(id)!,
    weight: weights.get(id),
    order: chosen.value.indexOf(id) + 1,
    available: chosen.value.includes(id) || canPick(config.value, trace.value!, chosen.value, id)
  }))
})
const preview = computed(() => {
  const effects: Record<string, number> = Object.create(null)
  for (const id of chosen.value)
    for (const [k, v] of Object.entries(cards.get(id)?.effects ?? {}))
      effects[k] = (effects[k] ?? 0) + v
  return format(effects)
})
const highest = computed(() => {
  const ranks = options.value.map(({ card }) => card.rank ?? 0)
  if (!ranks.length || Math.max(...ranks) === Math.min(...ranks)) return
  return Math.max(...ranks)
})
const occupancy = computed(() => {
  const bySlot = new Map<string, Set<string>>()
  for (const id of trace.value?.selected ?? []) {
    const c = cards.get(id)!
    if (!c.slot) continue
    if (!bySlot.has(c.slot)) bySlot.set(c.slot, new Set())
    bySlot.get(c.slot)!.add(c.kind ?? id)
  }
  return Object.entries({
    ...playAdapter(initial.mode)?.rules?.defaultSlots,
    ...initial.slots
  }).map(([key, max]) => {
    const count = bySlot.get(key)?.size ?? 0
    return { key, count, max }
  })
})
function toggle(id: string) {
  chosen.value = chosen.value.includes(id)
    ? chosen.value.filter((v) => v !== id)
    : [...chosen.value, id]
}
function reroll() {
  if (!current.value?.canRefresh) return
  chosen.value = []
  refresh.value++
}
function advance(skip = false) {
  const s = current.value
  if (!s || (!skip && (!s.required || chosen.value.length !== s.required))) return
  moves.value = [...moves.value, { refresh: refresh.value, selected: skip ? [] : chosen.value }]
  refresh.value = 0
  chosen.value = []
}
function rewind(index: number) {
  const move = moves.value[index]
  if (!move) return
  refresh.value = move.refresh
  moves.value = moves.value.slice(0, index)
  chosen.value = []
  tab.value = 'manual'
}
function auto() {
  try {
    const result = autoDraft(config.value, run.value, policy.value)
    reset()
    moves.value = result.steps.map(({ selected, refresh, random }) => ({
      selected,
      refresh,
      random
    }))
    tab.value = 'route'
  } catch (e) {
    error.value = String(e)
  }
}
function saveHistory() {
  downloadFile(
    'draft-history.json',
    JSON.stringify(
      {
        level: props.level.id,
        loadout: loadout.value,
        draft: config.value,
        run: run.value,
        moves: moves.value,
        trace: trace.value
      },
      null,
      2
    )
  )
}
</script>
<template>
  <DraftEditor
    v-if="editing"
    :project="project"
    :draft="config"
    :lang="lang"
    @apply="emit('apply', $event)"
    @cancel="editing = false"
  />
  <div v-else class="ga-stack draft" :data-draft-step="step ? step.index + 1 : 0">
    <section class="ga-box setup">
      <div class="ga-row">
        <h3>{{ t('stage') }} {{ level.id }} · {{ config.name }}</h3>
        <span class="ga-tag">{{ offer }} {{ t('of') }} {{ take }}</span>
        <small>{{ t(config.evidence === 'configured' ? 'config' : 'model') }}</small>
        <span class="ga-fill" />
        <button
          v-if="config !== initial"
          data-draft-save
          class="sim-primary"
          @click="emit('apply', config)"
        >
          {{ t('save') }}
        </button>
        <button data-draft-edit @click="editing = true">{{ t('edit') }}</button>
      </div>
      <div class="ga-fields top">
        <label v-if="project.build" class="wide"
          >{{ t('loadout')
          }}<select v-model="loadout" data-draft-loadout>
            <option v-for="l in project.build.loadouts" :key="l.id" :value="l.id">
              {{ l.name }}
            </option>
          </select></label
        >
        <label
          >{{ t('poolId')
          }}<select v-model="pool" data-draft-pool>
            <option v-if="!basePool" disabled value="">{{ t('pickPool') }}</option>
            <option v-for="id in Object.keys(initial.pools)" :key="id" :value="id">{{ id }}</option>
          </select></label
        >
        <label
          >{{ t('choices')
          }}<select v-model.number="offer" data-draft-offer>
            <option v-for="n in draftLimits.offer" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <label
          >{{ t('picks')
          }}<select v-model.number="take" data-draft-take>
            <option v-for="n in offer" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <label v-if="tab !== 'battle' || !genericStage"
          >{{ t('rounds')
          }}<select v-model.number="rounds" data-draft-rounds>
            <option v-for="n in poolSize" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <label
          >{{ t('seed') }}<input v-model.number.lazy="seed" type="number" step="1" data-draft-seed
        /></label>
      </div>
      <details>
        <summary>
          {{ t('more') }} · {{ t('limitRefresh') }} {{ config.refreshes }} · {{ t('price') }}
          {{ config.cost }} · {{ t('budget') }} {{ config.budget }}
        </summary>
        <p>{{ t('configHint') }}</p>
        <p v-if="config.evidence === 'assumed' && config.notes?.length">{{ t('original') }}</p>
        <p v-for="note in config.notes" :key="note">{{ note }}</p>
        <small>{{ config.source }}</small>
      </details>
      <small v-if="style.scope && tab !== 'battle'">{{ style.scope(lang) }}</small>
    </section>
    <p v-if="!pool" class="warning">{{ t('noPool') }}</p>
    <p v-if="error || status.error" role="alert" class="warning">
      {{ error || status.error }} <button @click="reset">{{ t('reset') }}</button>
    </p>
    <template v-if="trace && step">
      <div class="ga-row">
        <button
          v-for="k in tabs"
          :key="k"
          :data-draft-tab="k"
          :class="{ active: tab === k }"
          :aria-pressed="tab === k"
          @click="tab = k"
        >
          {{ k === 'battle' && genericStage ? stageText('stage', lang) : t(k)
          }}{{ k === 'route' ? ' · ' + moves.length : '' }}
        </button>
        <span class="ga-fill" />
        <button :disabled="!moves.length && !refresh" @click="saveHistory">
          ↓ {{ t('export') }}
        </button>
      </div>
      <section v-if="tab === 'manual'" class="ga-box">
        <div v-if="current" class="ga-row">
          <h3>{{ t('round') }} {{ step.index + 1 }} / {{ rounds }}</h3>
          <strong v-if="step.level != null">{{ t('level') }} {{ step.level }}</strong>
          <small v-if="step.xp != null">{{ t('xp') }} {{ step.xp }}</small>
          <small>{{ t('group') }} {{ step.group }} · {{ t('active') }} {{ step.eligible }}</small>
          <span class="ga-fill" /><strong
            >{{ t('chosen') }} {{ chosen.length }} / {{ step.required }}</strong
          >
        </div>
        <h3 v-else data-draft-done>{{ t('finish') }} · {{ rounds }} / {{ rounds }}</h3>
        <progress :max="rounds" :value="moves.length" :aria-label="t('rounds')" />
        <template v-if="current">
          <div class="hand" v-if="options.length">
            <button
              v-for="{ card: c, weight, order, available } in options"
              :key="c.id"
              class="pick-card"
              :class="{ picked: order }"
              :data-draft-card="c.id"
              :aria-pressed="!!order"
              :disabled="!available"
              @click="toggle(c.id)"
            >
              <span class="ga-row">
                <span class="type">{{ label(c.slot ?? c.tags?.[0] ?? c.id) }}</span>
                <span v-if="c.level != null">Lv.{{ c.level }}</span
                ><span class="ga-fill" />
                <span v-if="highest != null && (c.rank ?? 0) === highest" class="ga-tag">{{
                  t('best')
                }}</span>
                <span class="check">{{ order ? '✓ ' + order : '' }}</span>
              </span>
              <strong>{{ name(c.id) }}</strong>
              <small v-if="c.name && !c.name.includes(c.id)">#{{ c.id }}</small>
              <span class="delta" v-if="Object.keys(c.effects ?? {}).length">{{
                format(c.effects)
              }}</span>
              <small v-if="c.partial" class="warning">{{
                style.partial?.(lang) ?? t('partial')
              }}</small>
              <small v-if="style.details && c.kind">{{ style.details(c, lang) }}</small>
              <small v-else-if="c.tags?.length">{{ c.tags.map(label).join(' · ') }}</small>
              <span class="foot"
                >{{ t('weight') }} {{ weight }} · {{ t('rank') }} {{ c.rank ?? 0 }}</span
              >
            </button>
          </div>
          <p v-if="!options.length">{{ t('emptyOffer') }}</p>
          <p v-else-if="!options.some((o) => o.available)" class="warning">{{ t('conflict') }}</p>
          <p v-else-if="step.required < take" class="warning">
            {{ t('short') }} {{ step.required }}
          </p>
          <p v-if="chosen.length">{{ t('preview') }} · {{ preview }}</p>
          <details v-if="step.history.length">
            <summary>{{ t('earlier') }} · {{ step.history.length }}</summary>
            <p v-for="(row, i) in step.history" :key="i">{{ row.map(name).join(' / ') }}</p>
          </details>
        </template>
        <div class="ga-row">
          <template v-if="current">
            <button
              class="sim-primary"
              data-draft-confirm
              :disabled="!chosen.length || chosen.length !== step.required"
              @click="advance()"
            >
              {{ t('pick') }}
            </button>
            <button data-draft-refresh :disabled="!current.canRefresh" @click="reroll">
              {{ t('reroll') }} {{ refresh }} / {{ config.refreshes }}
            </button>
            <button data-draft-skip @click="advance(true)">{{ t('skip') }}</button>
          </template>
          <button v-else class="sim-primary" @click="tab = 'route'">{{ t('route') }}</button>
          <span class="ga-fill" />
          <button data-draft-undo :disabled="!moves.length" @click="rewind(moves.length - 1)">
            {{ t('back') }}
          </button>
          <button data-draft-reset @click="reset">{{ t('reset') }}</button>
        </div>
        <div class="ga-row summary">
          <strong>{{ t('selected') }} {{ trace.selected.length }}</strong
          ><small
            >{{ t('left') }} {{ Number(trace.remaining.toFixed(5)) }} / {{ config.budget }}</small
          ><small>{{ t('omitted') }} {{ trace.skipped }}</small
          ><span class="ga-fill" /><small>{{ t('effects') }} · {{ format(trace.effects) }}</small>
        </div>
        <div v-if="occupancy.length" class="ga-row">
          <small>{{ t('slots') }}</small>
          <span class="slots" v-for="{ key, count, max } in occupancy" :key="key">
            {{ label(key) }} {{ count }} / {{ max }}
            <span v-if="max <= 12" class="marks" aria-hidden="true"
              ><i v-for="n in max" :key="n" :class="{ used: n <= count }"
            /></span>
          </span>
        </div>
      </section>
      <DraftPool v-if="tab === 'pool'" :draft="config" :step="step" :lang="lang" />
      <DraftHistory
        v-if="tab === 'route'"
        :draft="config"
        :trace="trace"
        :lang="lang"
        @rewind="rewind"
      />
      <section
        v-show="tab === 'manual' || tab === 'compare' || tab === 'battle'"
        class="ga-box strategy"
      >
        <div class="ga-fields">
          <label v-if="tab === 'manual'"
            >{{ t('policy')
            }}<select v-model="policy" data-draft-policy>
              <option value="priority">{{ t('priority') }}</option>
              <option value="random">{{ t('random') }}</option>
              <option v-if="tag" value="tag">{{ t('tag') }}</option>
            </select></label
          >
          <label v-if="tags.length"
            >{{ t('prefer')
            }}<select v-model="tag" data-draft-tag>
              <option value="">{{ t('noTag') }}</option>
              <option v-for="k in tags" :key="k" :value="k">{{ label(k) }}</option>
            </select></label
          >
          <label class="wide"
            >{{ t('focus')
            }}<select v-model="target" data-draft-target>
              <option value="">{{ t('noTarget') }}</option>
              <option v-for="c in initial.cards" :key="c.id" :value="c.id">{{ name(c.id) }}</option>
            </select></label
          >
          <label
            >{{ t('autoRefresh')
            }}<select v-model="autoRefresh" data-draft-refresh-rule>
              <option value="never">{{ t('never') }}</option>
              <option v-if="tag" value="tag">{{ t('missTag') }}</option>
              <option v-if="target" value="target">{{ t('missTarget') }}</option>
            </select></label
          >
          <button v-if="tab === 'manual'" data-draft-auto @click="auto">{{ t('auto') }}</button>
        </div>
        <small>{{ t('tip') }} {{ tab === 'manual' && moves.length ? t('replace') : '' }}</small>
      </section>
      <DraftCompare
        v-show="tab === 'compare'"
        :draft="config"
        :run="run"
        :project="project"
        :level="level"
        :lang="lang"
        :loadout="loadout"
      />
      <StagePanel
        v-if="genericStage && visitedBattle"
        :defaults="defaults"
        v-show="tab === 'battle'"
        :active="visible && tab === 'battle'"
        :draft="config"
        :run="stageRun"
        :project="project"
        :level="level"
        :lang="lang"
        :loadout="loadout"
        :moves="moves"
        @apply="emit('simulation', $event, config)"
      />
      <component
        :is="style.battle"
        v-else-if="style.battle && visitedBattle"
        v-show="tab === 'battle'"
        :active="visible && tab === 'battle'"
        :draft="config"
        :run="run"
        :project="project"
        :level="level"
        :lang="lang"
        :loadout="loadout"
        :moves="moves"
      />
    </template>
  </div>
</template>
<style scoped>
.draft {
  container-type: inline-size;
  container-name: draft;
  overflow-wrap: anywhere;
}
.slots,
.marks {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.marks {
  gap: 3px;
  margin-right: 8px;
}
.marks i {
  width: 13px;
  height: 6px;
  background: var(--sim-tint);
  border-radius: 2px;
}
.marks i.used {
  background: var(--sim-accent);
}
.draft .setup,
.draft .strategy {
  gap: 8px;
}
.draft .top > * {
  flex: 1 1 78px;
}
.draft .ga-fields .wide {
  flex: 2 1 146px;
}
.draft summary {
  cursor: pointer;
  color: var(--sim-dim);
  font-size: 12px;
}
.draft progress {
  accent-color: var(--sim-accent);
  height: 6px;
  width: 100%;
}
.hand {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
  gap: 12px;
}
.draft button.pick-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  white-space: normal;
  line-height: 1.5;
  text-align: start;
  min-height: 164px;
  background: linear-gradient(150deg, var(--sim-tint), var(--bg-input) 78%);
  padding: 14px;
  border-radius: 12px;
  transition: border-color 0.15s;
}
.draft button.pick-card:hover:not(:disabled),
.draft button.picked {
  border-color: var(--sim-accent);
  box-shadow: inset 0 0 0 1px var(--sim-accent);
}
.pick-card strong {
  font-size: 15px;
}
.pick-card .check {
  border: 1px solid var(--border);
  border-radius: 20px;
  min-width: 19px;
  min-height: 19px;
  text-align: center;
  padding: 0 5px;
}
.picked .check {
  background: var(--sim-accent);
  color: var(--bg-panel);
}
.pick-card .type,
.pick-card .delta {
  color: var(--sim-accent);
  font-weight: 600;
}
.pick-card .foot,
.summary {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
.pick-card .foot {
  margin-top: auto;
  font-size: 12px;
}
@container draft (max-width:640px) {
  .hand {
    grid-template-columns: 1fr;
  }
  .draft button.pick-card {
    min-height: 0;
    gap: 4px;
    padding: 10px;
  }
}
</style>
