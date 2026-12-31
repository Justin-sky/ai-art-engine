<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { targets, type AnalysisProject } from '@shared/gameAssets/analysis/project'
import { inspectLevels } from '@shared/gameAssets/levels/analyze'
import { levelMetrics, levelPresentation } from './adapters/levels'
import type { LevelSet, LevelSimulation } from '@shared/gameAssets/levels/types'
import { stageHasDraws, type StageDefaults } from '@shared/gameAssets/levels/stage'
import { stageText } from '@renderer/i18n/locales/levelStage'
import StagePanel from './StagePanel.vue'
import { levelText, type LevelText } from '@renderer/i18n/locales/levels'
import { downloadFile } from '../simulation/editor'
import { readLevels } from './levelSource'
import LevelImport from './LevelImport.vue'
import LevelCurve from './LevelCurve.vue'
import LevelEvents from './LevelEvents.vue'
import LevelGrid from './LevelGrid.vue'
import LevelTrialPanel from './LevelTrialPanel.vue'
import DraftView from './DraftView.vue'
import DraftEditor from './DraftEditor.vue'
import type { DraftConfig } from '@shared/gameAssets/draft/types'

const props = defineProps<{
  project: AnalysisProject
  lang: Lang
  initialDraft?: boolean
  initialBattle?: boolean
  initialStage?: StageDefaults
}>()
const index = defineModel<number>('index', { required: true })
const emit = defineEmits<{
  change: [levels?: LevelSet, keepStage?: boolean]
  map: [
    target: string,
    field: string,
    value: number,
    source: string,
    evidence: 'configured' | 'assumed'
  ]
}>()
const t = (k: LevelText) => levelText(k, props.lang)
const set = shallowRef<LevelSet>()
const busy = ref(false),
  error = ref(''),
  importing = ref(false),
  confirm = ref(false)
const tabs = ['details', 'routes', 'draft', 'trial', 'issues'] as const
const tab = ref<(typeof tabs)[number]>(props.initialDraft ? 'draft' : 'details')
const importingDraft = ref(false)
const draftIndex = ref(-1)
const openBattle = ref(!!props.initialBattle)
watch([tab, index], () => {
  if (tab.value === 'draft') draftIndex.value = index.value
})
function applyDraft(draft: DraftConfig) {
  const ids = Object.keys(draft.stagePools ?? {})
  const base = set.value ?? {
    schema: 'levels@1' as const,
    name: draft.name,
    source: draft.source,
    evidence: draft.evidence,
    levels: (ids.length ? ids : ['1']).map((id) => ({ id }))
  }
  importingDraft.value = false
  tab.value = 'draft'
  emit('change', { ...base, draft }, true)
}
const chapter = ref<string>(),
  search = ref(''),
  start = ref(0),
  issueStart = ref(0),
  category = ref(''),
  jump = ref(50)
const pageSize = 12
const list = computed(() => set.value?.levels ?? [])
const current = computed(() => list.value[index.value])
function openStage() {
  openBattle.value = true
  tab.value = current.value && stageHasDraws(current.value) && set.value?.draft ? 'draft' : 'trial'
}
function applySimulation(model: LevelSimulation, draft = set.value?.draft) {
  if (!set.value || !current.value) return
  const levels = list.value.slice()
  levels[index.value] = { ...current.value, simulation: model }
  tab.value = draft && stageHasDraws(levels[index.value]!) ? 'draft' : 'trial'
  openBattle.value = true
  emit('change', { ...set.value, levels, draft }, true)
}
const analysis = computed(() => set.value && inspectLevels(set.value, jump.value))
const chapters = computed(() => [...(analysis.value?.chapters.keys() ?? [])])
const rows = computed(() =>
  chapter.value === undefined
    ? list.value.map((_, i) => i)
    : (analysis.value?.chapters.get(chapter.value) ?? [])
)
const matches = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? rows.value.filter((i) => label(i).toLowerCase().includes(q)) : rows.value
})
const visible = computed(() => matches.value.slice(start.value, start.value + pageSize))
const issues = computed(() => analysis.value?.issues ?? [])
const categories = computed(() => Array.from(new Set(issues.value.map((v) => v.code))))
const filtered = computed(() =>
  issues.value.filter((v) => !category.value || category.value === v.code)
)
const local = computed(() => issues.value.filter((v) => v.at === index.value))
const flagged = computed(() => new Set(issues.value.map((v) => v.at)))
const label = (i: number) => [list.value[i]!.id, list.value[i]!.name].filter(Boolean).join(' · ')
const target = ref('new'),
  field = ref(0)
const available = computed(() => targets(props.project))
const detail = computed(
  () => current.value && levelPresentation(current.value)?.detail(current.value, props.lang)
)
const stats = computed(() =>
  levelMetrics.flatMap(({ key, label, read, estimated }) => {
    const value = current.value && read(current.value)
    return value === undefined ? [] : [{ key, value, estimated, name: label(props.lang) }]
  })
)
const change = computed(() => {
  const parents = analysis.value?.prev[index.value] ?? []
  const power = current.value?.power,
    base = parents.length === 1 ? list.value[parents[0]!]!.power : undefined
  if (power === undefined || base === undefined || base <= 0) return
  const delta = 100 * (power / base - 1)
  return (delta > 0 ? '+' : '') + delta.toFixed(1) + '%'
})
function mapValue() {
  const stat = stats.value[field.value]
  if (!stat || !current.value) return
  emit(
    'map',
    target.value,
    stat.key,
    stat.value,
    (current.value.source ?? set.value!.source) + ' [' + current.value.id + '] · ' + stat.key,
    set.value?.evidence === 'configured' && !stat.estimated ? 'configured' : 'assumed'
  )
}
function select(i: number) {
  if (!list.value[i]) return
  if (!rows.value.includes(i)) chapter.value = list.value[i]!.chapter ?? ''
  if (!matches.value.includes(i)) search.value = ''
  index.value = i
  field.value = 0
  start.value = Math.max(0, Math.floor(matches.value.indexOf(i) / pageSize) * pageSize)
  if (tab.value === 'issues') tab.value = 'details'
}
function filter() {
  start.value = 0
  if (matches.value.length && !matches.value.includes(index.value)) select(matches.value[0]!)
}
function changeChapter() {
  search.value = ''
  filter()
}
function changeThreshold(event: Event) {
  const input = event.target as HTMLInputElement
  jump.value = Math.min(100000, Math.max(1, Number(input.value) || 50))
  input.value = String(jump.value)
}
watch(
  () => props.project,
  async (p, _, cancel) => {
    const ctrl = new AbortController()
    cancel(() => ctrl.abort())
    error.value = ''
    set.value = undefined
    busy.value = true
    try {
      const data = await readLevels(p, ctrl.signal)
      if (ctrl.signal.aborted) return
      set.value = data
      if (!data) return
      let row = list.value[index.value] ? index.value : 0
      if (
        index.value < 0 &&
        list.value[0]?.trial?.kind === 'duel' &&
        list.value[0]?.id === p.build?.active &&
        list.value.length > 1
      )
        row = 1
      chapter.value = list.value[row]?.chapter ?? ''
      select(row)
      if (props.initialBattle && current.value?.simulation) openStage()
    } catch (e) {
      if (!ctrl.signal.aborted) error.value = String(e)
    } finally {
      if (!ctrl.signal.aborted) busy.value = false
    }
  },
  { immediate: true }
)
watch([jump, category], () => {
  issueStart.value = 0
  if (category.value && !categories.value.some((k) => k === category.value)) category.value = ''
})
function apply(data?: LevelSet) {
  importing.value = false
  confirm.value = false
  search.value = category.value = ''
  tab.value = 'details'
  emit('change', data)
}
function save(report = false) {
  if (!set.value) return
  const { name, source, evidence } = set.value
  const out = report
    ? {
        name,
        source,
        evidence,
        levelCount: list.value.length,
        jumpPercent: jump.value,
        issues: issues.value.map((v) => ({ ...v, levelId: list.value[v.at]!.id }))
      }
    : set.value
  downloadFile(
    name.replace(/[^a-z0-9\p{L}._-]+/giu, '_').slice(0, 80) +
      (report ? '.checks.json' : '.levels.json'),
    JSON.stringify(out)
  )
}
</script>
<template>
  <div class="ga-dash levels">
    <div class="ga-row">
      <h2>
        {{ t('levels') }}<span v-if="set"> · {{ list.length }}</span>
      </h2>
      <span v-if="set" class="ga-tag" :class="{ warning: set.evidence !== 'configured' }">{{
        t(set.evidence)
      }}</span>
      <span class="ga-fill" />
      <button
        v-if="project.levels"
        @click="confirm ? apply() : (confirm = true)"
        @blur="confirm = false"
      >
        {{ t(confirm ? 'confirm' : 'reset') }}
      </button>
      <button v-if="set" data-level-export @click="save()">↓ {{ t('export') }}</button>
      <button class="sim-primary" data-level-import-open @click="importing = !importing">
        {{ t('load') }}
      </button>
    </div>
    <LevelImport
      v-if="importing"
      :project="project"
      :lang="lang"
      @apply="apply"
      @cancel="importing = false"
    />
    <div v-if="error" role="alert" class="warning">{{ error }}</div>
    <p v-if="busy">{{ t('busy') }}</p>
    <div v-else-if="!set" class="ga-box">
      <b>{{ t('empty') }}</b>
      <p>{{ t('schema') }}</p>
      <button v-if="!importingDraft" @click="importingDraft = true">{{ t('addDraft') }}</button>
      <DraftEditor
        v-else
        :project="project"
        :lang="lang"
        @apply="applyDraft"
        @cancel="importingDraft = false"
      />
    </div>
    <template v-if="set && analysis && current">
      <details class="sources">
        <summary>{{ t('source') }} · {{ set.name }} · {{ set.source }}</summary>
        <p v-for="(note, i) in set.notes" :key="i">{{ note }}</p>
      </details>
      <div class="workspace" data-level-ready>
        <aside class="ga-box list">
          <label v-if="chapters.length > 1"
            >{{ t('chapter')
            }}<select v-model="chapter" @change="changeChapter" data-level-chapter>
              <option :value="undefined">{{ t('all') }} · {{ list.length }}</option>
              <option v-for="key in chapters" :key="key" :value="key">
                {{ key || '—' }} · {{ analysis.chapters.get(key)?.length }}
              </option>
            </select></label
          >
          <input
            v-model="search"
            type="search"
            :placeholder="t('filter')"
            :aria-label="t('filter')"
            data-level-search
            @input="filter"
          />
          <div class="entries">
            <button
              v-for="i in visible"
              :key="i"
              :data-level-id="list[i]!.id"
              :title="label(i)"
              :class="{ active: index === i }"
              :aria-pressed="index === i"
              @click="select(i)"
            >
              <span>{{ label(i) }}</span
              ><b v-if="flagged.has(i)" class="warning">!</b>
            </button>
          </div>
          <small v-if="!matches.length">{{ t('none') }}</small>
          <div v-if="matches.length > pageSize" class="ga-row pagination">
            <button :disabled="start === 0" :aria-label="t('prev')" @click="start -= pageSize">
              ‹
            </button>
            <small>{{ start + 1 }}–{{ start + visible.length }} / {{ matches.length }}</small>
            <button
              :disabled="start + pageSize >= matches.length"
              :aria-label="t('next')"
              @click="start += pageSize"
            >
              ›
            </button>
          </div>
        </aside>
        <main class="ga-stack selection">
          <div class="ga-row">
            <button
              v-for="k in tabs"
              :key="k"
              :class="{ active: tab === k }"
              :aria-pressed="tab === k"
              :data-level-tab="k"
              @click="tab = k"
            >
              {{ t(k) }}{{ k === 'issues' ? ' · ' + issues.length : '' }}
            </button>
          </div>
          <template v-if="tab === 'draft' || draftIndex === index">
            <DraftView
              v-if="set.draft"
              v-show="tab === 'draft'"
              :key="index"
              :draft="set.draft"
              :initial-battle="openBattle"
              :defaults="initialStage?.stage === current.id ? initialStage : undefined"
              :visible="tab === 'draft'"
              @battle="openBattle = $event"
              @simulation="applySimulation"
              :project="project"
              :level="current"
              :lang="lang"
              @apply="applyDraft"
            />
            <DraftEditor
              v-else-if="tab === 'draft'"
              :project="project"
              :lang="lang"
              @apply="applyDraft"
              @cancel="tab = 'details'"
            />
          </template>
          <section class="ga-box" v-if="tab === 'issues'">
            <div class="ga-row">
              <h3>{{ t('checks') }} · {{ filtered.length }}</h3>
              <span class="ga-fill" /><button @click="save(true)">↓ {{ t('report') }}</button>
            </div>
            <div class="ga-fields">
              <label
                >{{ t('issues')
                }}<select v-model="category">
                  <option value="">{{ t('all') }}</option>
                  <option v-for="c in categories" :key="c" :value="c">{{ t(c) }}</option>
                </select></label
              >
              <label
                >{{ t('jumpLabel')
                }}<input type="number" min="1" max="100000" :value="jump" @change="changeThreshold"
              /></label>
            </div>
            <small>{{ t('notice') }}</small>
            <p v-if="!filtered.length">{{ t('noIssues') }}</p>
            <button
              v-for="(issue, n) in filtered.slice(issueStart, issueStart + 25)"
              :key="n"
              class="issue"
              :data-level-jump="list[issue.at]!.id"
              @click="select(issue.at)"
            >
              <b>{{ label(issue.at) }}</b> · {{ t(issue.code) }} {{ issue.detail }} ↗
            </button>
            <div v-if="filtered.length > 25" class="ga-row">
              <button :disabled="!issueStart" @click="issueStart -= 25">{{ t('prev') }}</button>
              {{ issueStart + 1 }}–{{ Math.min(issueStart + 25, filtered.length) }}
              <button :disabled="issueStart + 25 >= filtered.length" @click="issueStart += 25">
                {{ t('next') }}
              </button>
            </div>
          </section>
          <template v-else-if="tab !== 'draft'">
            <div class="ga-row">
              <h3 data-level-selected>{{ label(index) }}</h3>
              <button
                v-if="
                  current.simulation && (tab !== 'trial' || (set.draft && stageHasDraws(current)))
                "
                class="sim-primary"
                data-level-stage
                @click="openStage"
              >
                {{ stageText('inspect', lang) }} ↗
              </button>
              <span v-if="current.kind" class="ga-tag">{{ current.kind }}</span>
              <small v-if="detail">{{ detail }}</small>
            </div>
            <p v-for="(v, n) in local.slice(0, 5)" :key="n" class="warning">
              {{ t(v.code) }} {{ v.detail }}
            </p>
            <StagePanel
              v-if="tab === 'trial' && (!set.draft || !stageHasDraws(current))"
              :key="'stage-' + index"
              :defaults="initialStage?.stage === current.id ? initialStage : undefined"
              :active="true"
              :project="project"
              :level="current"
              :lang="lang"
              :draft="set.draft"
              @apply="applySimulation"
            />
            <LevelTrialPanel
              v-if="tab === 'trial'"
              :key="index"
              :project="project"
              :level="current"
              :lang="lang"
              :generic="!list.some((l) => levelPresentation(l))"
            />
            <section v-else-if="tab === 'routes'" class="ga-box">
              <p>{{ t('links') }}</p>
              <div class="route">
                <div>
                  <small>{{ t('before') }}</small>
                  <button v-for="i in analysis.prev[index]" :key="i" @click="select(i)">
                    {{ label(i) }}
                  </button>
                  <small v-if="!current.requires?.length">{{ t('entry') }}</small>
                </div>
                <b>→</b>
                <div>
                  <small>{{ t('current') }}</small
                  ><strong class="linked">{{ label(index) }}</strong>
                </div>
                <b>→</b>
                <div>
                  <small>{{ t('after') }}</small>
                  <button v-for="i in analysis.next[index]" :key="i" @click="select(i)">
                    {{ label(i) }}
                  </button>
                  <small v-if="!analysis.next[index]?.length">{{ t('last') }}</small>
                </div>
              </div>
              <p v-if="current.unlock != null">{{ t('unlock') }} · {{ current.unlock }}</p>
              <p v-if="current.goal">{{ t('goal') }} · {{ current.goal }}</p>
              <small>{{ current.source }}</small>
            </section>
            <template v-else>
              <section class="ga-box overview">
                <div class="stats" v-if="stats.length">
                  <div v-for="s in stats" :key="s.key">
                    <small>{{ s.name }}</small>
                    <strong>{{
                      s.value.toLocaleString(lang, { maximumSignificantDigits: 10 })
                    }}</strong>
                    <small v-if="s.key === 'power' && change" class="linked"
                      >{{ t('compare') }} {{ change }}</small
                    >
                  </div>
                </div>
                <div class="ga-row" v-if="current.goal || current.cost || current.rewards?.length">
                  <span v-if="current.goal">{{ t('goal') }} · {{ current.goal }}</span>
                  <span v-if="current.cost">{{ t('cost') }} · {{ current.cost }}</span>
                  <span v-if="current.rewards?.length"
                    >{{ t('rewards') }} · {{ current.rewards.join(' / ') }}</span
                  >
                </div>
                <small v-if="current.source">{{ current.source }}</small>
                <details v-if="stats.length">
                  <summary>{{ t('bind') }}</summary>
                  <div class="ga-fields">
                    <select v-model="field" :aria-label="t('metric')">
                      <option v-for="(s, i) in stats" :key="s.key" :value="i">
                        {{ s.name }} · {{ s.value }}
                      </option>
                    </select>
                    <select v-model="target" :aria-label="t('bind')">
                      <option value="new">{{ t('create') }}</option>
                      <option v-for="v in available" :key="v.key" :value="v.key">
                        {{ v.name }} · {{ v.key }}
                      </option>
                    </select>
                    <button @click="mapValue">{{ t('apply') }}</button>
                  </div>
                </details>
              </section>
              <LevelCurve :levels="list" :rows="rows" :index="index" :lang="lang" @pick="select" />
              <LevelGrid v-if="current.map" :map="current.map" :lang="lang" />
              <LevelEvents
                v-if="current.events?.length"
                :key="index"
                :events="current.events"
                :lang="lang"
              />
              <p v-else-if="current.waveCount">{{ t('noEvents') }}</p>
            </template>
          </template>
        </main>
      </div>
    </template>
  </div>
</template>
<style scoped>
.ga .levels {
  width: min(100%, 1400px);
  overflow-wrap: anywhere;
}
.workspace {
  display: grid;
  align-items: start;
  grid-template-columns: clamp(175px, 19%, 255px) minmax(0, 1fr);
  gap: 18px;
}
.list {
  padding: 12px;
  gap: 9px;
  position: sticky;
  top: 12px;
}
.entries {
  display: grid;
  gap: 3px;
}
.entries button {
  display: flex;
  justify-content: space-between;
  gap: 5px;
  text-align: start;
  border-color: transparent;
}
.entries button span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.pagination {
  justify-content: space-between;
}
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr));
  gap: 10px 18px;
}
.stats strong {
  display: block;
  font-weight: 600;
  font-size: 16px;
}
.overview {
  gap: 7px;
}
.levels .issue,
.route button {
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
.route {
  display: grid;
  grid-template-columns: 1fr auto 1fr auto 1fr;
  gap: 12px;
  align-items: center;
  text-align: center;
}
.route div {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  overflow: auto;
  max-height: 360px;
}
.route b {
  color: var(--sim-accent);
  font-size: 20px;
}
.sources {
  border-block: 1px solid var(--border);
}
.sources p {
  padding-block: 4px;
}
@container gameanalysis (max-width:760px) {
  .workspace {
    grid-template-columns: 1fr;
  }
  .list {
    position: static;
  }
  .entries {
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
  }
  .ga .levels {
    padding: 12px;
  }
  .route {
    display: flex;
    flex-direction: column;
  }
  .route b {
    transform: rotate(90deg);
  }
}
</style>
