<script setup lang="ts">
import type { ImpactGoal } from '@shared/gameAssets/analysis/impact'
import { reclassify } from '@shared/gameAssets/analysis/reclassify'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import { genreLabel, recognizeGame } from '@shared/gameAssets/analysis/catalog'
import {
  genres,
  type Genre,
  type Lang,
  type AnalysisModels
} from '@shared/gameAssets/analysis/contract'
import {
  bindFact,
  changeValue,
  createAnalysis,
  parseInference,
  reconcileLinks,
  targets,
  maxProjectSize,
  opponentBindings,
  type AnalysisProject
} from '@shared/gameAssets/analysis/project'
import DataExplorer from './DataExplorer.vue'
import LevelView from './LevelView.vue'
import { campaignPanel } from './adapters'
import { projectPacks } from '@shared/gameAssets/adapters/projects'
import ImpactView from './ImpactView.vue'
import { readLevels } from './levelSource'
import type { LevelSet } from '@shared/gameAssets/levels/types'
import type { StageDefaults } from '@shared/gameAssets/levels/stage'
import type {
  AnalysisResult,
  TuningReport,
  TuningSpec
} from '@shared/gameAssets/analysis/experiment'
import { analysisText, type AnalysisText } from '@renderer/i18n/locales/analysisStudio'
import { downloadFile } from '../simulation/editor'
import '../simulation/simulation.css'
import NumericalEditor from '../simulation/NumericalEditor.vue'
import BuildEditor from '../build/BuildEditor.vue'
import EconomyWorkspace from './EconomyWorkspace.vue'
import AnalysisOverview from './AnalysisOverview.vue'
import AnalysisTuning from './AnalysisTuning.vue'
import WorldView from './WorldView.vue'
import CalibrationView from './CalibrationView.vue'
import RepositoryView from './RepositoryView.vue'
import { listSaved, readSaved, saveProject, removeProject, type Listing } from './storage'
import WorkerApp from './analysis.worker?worker'
import type { Job } from './analysis.worker'
import './analysis.css'

const props = defineProps<{
  publish?: (models: AnalysisModels) => void
  initialProject?: AnalysisProject
  initialLevels?: boolean
  initialDraft?: boolean
  initialBattle?: boolean
  initialLevelIndex?: number
  initialStage?: StageDefaults
  canvasSource?: () => AnalysisProject | undefined
}>()
const { locale } = useI18n()
const lang = computed<Lang>(() => (locale.value.startsWith('en') ? 'en' : 'zh'))
const t = (id: AnalysisText) => analysisText(id, lang.value)
const title = ref(''),
  description = ref(''),
  genre = ref<Genre | ''>(''),
  ai = ref(false)
const canAI = typeof window.studio?.generateText === 'function'
const auto = computed(() =>
  recognizeGame(title.value, lang.value, description.value, genre.value ? [genre.value] : undefined)
)
const saved = shallowRef<Listing[]>([]),
  removing = ref(''),
  home = ref(true),
  current = ref('')
const project = shallowRef<AnalysisProject>(),
  result = shallowRef<AnalysisResult>(),
  tuning = shallowRef<TuningReport>()
const zip = ref<HTMLInputElement>(),
  directory = ref<HTMLInputElement>(),
  load = ref<HTMLInputElement>()
type Page =
  | 'campaign'
  | 'overview'
  | 'impact'
  | 'levels'
  | 'numbers'
  | 'build'
  | 'world'
  | 'economy'
  | 'calibration'
  | 'tune'
  | 'repo'
  | 'datasets'
const page = ref<Page>('overview')
const goal = shallowRef<ImpactGoal>()
function optimize(request: ImpactGoal) {
  goal.value = request
  page.value = 'tune'
}
function navigate(next: Page) {
  if (next !== 'tune') goal.value = undefined
  page.value = next
}
const campaign = computed(() => (project.value ? campaignPanel(project.value) : undefined))
const tabs = computed(() =>
  (
    [
      'overview',
      'impact',
      'campaign',
      'levels',
      'datasets',
      'repo',
      'numbers',
      'build',
      'world',
      'economy',
      'calibration',
      'tune'
    ] as const
  ).filter(
    (key) =>
      (key !== 'campaign' || campaign.value) &&
      (key !== 'build' || project.value?.build) &&
      (key !== 'repo' || project.value?.inventory) &&
      (key !== 'datasets' || project.value?.datasets?.length)
  )
)
const busy = ref<Job['op'] | 'ai' | ''>(''),
  error = ref(''),
  progress = ref(''),
  notice = ref('')
const saveState = ref<'saving' | 'save' | 'failed' | ''>('')
const allTargets = computed(() => (project.value ? targets(project.value) : []))
const partial = computed(
  () =>
    project.value?.inventory?.omitted ||
    project.value?.inventory?.files.some((f) => f.unresolved || f.status !== 'read')
)
let worker: Worker | undefined,
  timer: ReturnType<typeof setTimeout> | undefined,
  sequence = 0
let revision = 0
let publishing: AbortController | undefined
const levelIndex = ref(-1)
function stop() {
  publishing?.abort()
  publishing = undefined
  sequence++
  clearTimeout(timer)
  worker?.terminate()
  worker = undefined
  busy.value = ''
  progress.value = ''
}
onBeforeUnmount(stop)
onMounted(async () => {
  if (props.initialProject) {
    activate(toRaw(props.initialProject), 'embedded')
    levelIndex.value = props.initialLevelIndex ?? -1
    if (props.initialLevels || props.initialDraft) page.value = 'levels'
  }
  try {
    saved.value = await listSaved()
  } catch (e) {
    error.value = String(e)
  }
})
function persist(p: AnalysisProject) {
  if (current.value === 'embedded') current.value = crypto.randomUUID()
  const id = current.value
  const run = ++revision
  saveState.value = 'saving'
  saveProject(id, p)
    .then((row) => {
      saved.value = [row, ...saved.value.filter((x) => x.id !== row.id)]
      if (revision === run) saveState.value = 'save'
    })
    .catch((e) => {
      if (revision === run) {
        saveState.value = 'failed'
        error.value = String(e)
      }
    })
}
function submit(job: Job) {
  stop()
  const seq = sequence
  error.value = ''
  notice.value = ''
  busy.value = job.op
  const fail = (msg: string) => {
    if (seq === sequence) {
      stop()
      error.value = msg
    }
  }
  try {
    const w = (worker = new WorkerApp())
    w.onerror = (e) => fail(e.message || 'Worker error')
    w.onmessageerror = () => fail('Invalid worker message')
    w.onmessage = ({ data }) => {
      if (seq !== sequence) return
      if (data.progress) {
        progress.value = data.progress.join(' / ')
        return
      }
      stop()
      if (data.error) error.value = data.error
      else if (data.project) activate(data.project)
      else if (data.result) result.value = data.result
      else if (data.tuning) tuning.value = data.tuning
    }
    w.postMessage(job)
  } catch (e) {
    fail(String(e))
  }
}
function run() {
  if (project.value)
    submit({
      op: 'run',
      project: projectPacks.preview(project.value)
    })
}
function activate(p: AnalysisProject, id?: string) {
  stop()
  goal.value = undefined
  current.value = id ?? crypto.randomUUID()
  project.value = p
  result.value = undefined
  tuning.value = undefined
  page.value = 'overview'
  levelIndex.value = -1
  home.value = false
  genre.value = ''
  if (!id) persist(p)
  else {
    revision++
    saveState.value = id === 'embedded' ? '' : 'save'
  }
  run()
}
function change(partial: Partial<AnalysisProject>) {
  if (!project.value) return
  stop()
  error.value = ''
  notice.value = ''
  result.value = undefined
  tuning.value = undefined
  goal.value = undefined
  const next = reconcileLinks({ ...project.value, ...partial })
  project.value = next
  persist(next)
  timer = setTimeout(run, 230)
}
function guarded(fn: () => void) {
  try {
    error.value = ''
    fn()
  } catch (e) {
    error.value = String(e)
  }
}
function editValue(key: string, v: number) {
  guarded(() => change(changeValue(project.value!, key, v)))
}
function bind(index: number, key: string) {
  guarded(() => change(bindFact(project.value!, index, key)))
}
function useCell(
  key: string,
  field: string,
  value: number,
  source: string,
  evidence: 'configured' | 'assumed' = 'configured'
) {
  guarded(() => {
    const p = project.value!
    if (key !== 'new') change(changeValue(p, key, value, source, evidence))
    else {
      const ids = new Set([...p.numerical.inputs, ...p.numerical.formulas].map((v) => v.id))
      let n = 1
      while (ids.has('cell' + n)) n++
      if (p.numerical.inputs.length >= 512) throw new Error('Input limit reached')
      const row = {
        id: 'cell' + n,
        name: field || 'cell' + n,
        value,
        source,
        evidence
      }
      change({ numerical: { ...p.numerical, inputs: [...p.numerical.inputs, row] } })
    }
    page.value = 'overview'
  })
}
function tune(spec: TuningSpec) {
  tuning.value = undefined
  submit({
    op: 'tune',
    project: projectPacks.preview(project.value!),
    spec
  })
}
function apply() {
  const report = tuning.value
  if (report)
    guarded(() => activate(changeValue(project.value!, report.spec.key, report.best.value)))
}
async function create() {
  if (busy.value || !title.value.trim()) return
  let profile = auto.value
  const language = lang.value
  if (ai.value && canAI && !genre.value) {
    busy.value = 'ai'
    const seq = ++sequence
    try {
      const response = await window.studio.generateText({
        system:
          'Classify the game. Return only JSON {"genres":["primary","secondary"],"mechanics":["mechanic"]}. Pick 1 to 4 codes from ' +
          genres.join(', ') +
          '. If unknown use general. Up to 8 mechanics in ' +
          language +
          '. Never make up measured values.',
        prompt: JSON.stringify({ title: profile.title, hints: description.value })
      })
      if (seq !== sequence) return
      profile = parseInference(profile.title, response.text ?? '', language)
    } catch (e) {
      if (seq === sequence) {
        stop()
        error.value = String(e)
      }
      return
    }
  }
  stop()
  guarded(() => activate(createAnalysis(profile, language)))
}
function fileChange(event: Event, kind: 'zip' | 'folder' | 'open') {
  const picker = event.target as HTMLInputElement
  const files = Array.from(picker.files ?? [])
  picker.value = ''
  const first = files[0]
  if (!first) return
  if (kind === 'open') {
    if (first.size > maxProjectSize) {
      error.value = 'JSON > 96 MiB'
      return
    }
    submit({ op: 'open', file: first })
    return
  }
  const root =
    kind === 'zip'
      ? first.name.replace(/\.zip$/i, '')
      : first.webkitRelativePath.split('/')[0] || first.name
  submit({
    op: 'scan',
    title: title.value.trim(),
    lang: lang.value,
    description: description.value,
    genres: genre.value ? [genre.value] : undefined,
    zip: kind === 'zip',
    root,
    files: files.map((file) => ({
      file,
      path: file.webkitRelativePath.replace(/^[^/]+\//, '') || file.name
    }))
  })
}
async function restore(id: string) {
  stop()
  const seq = sequence
  busy.value = 'open'
  try {
    const p = await readSaved(id)
    if (seq === sequence) activate(p, id)
  } catch (e) {
    if (seq === sequence) {
      stop()
      error.value = String(e)
    }
  }
}
async function remove(id: string) {
  if (removing.value !== id) {
    removing.value = id
    return
  }
  try {
    await removeProject(id)
    saved.value = saved.value.filter((v) => v.id !== id)
    removing.value = ''
    if (id === current.value) {
      project.value = undefined
      current.value = ''
      saveState.value = ''
    }
  } catch (e) {
    error.value = String(e)
  }
}
function download(which: 'report' | 'repo' | 'analysis') {
  const p = project.value!
  const data =
    which === 'report'
      ? {
          profile: p.profile,
          seed: p.seed,
          bindings: p.bindings,
          links: p.links,
          targets: targets(p),
          result: result.value,
          tuning: tuning.value
        }
      : which === 'repo'
        ? p.inventory
        : p
  guarded(() =>
    downloadFile(
      p.profile.title.replace(/[\\/:*?"<>|]/g, '_') + '.' + which + '.json',
      JSON.stringify(data)
    )
  )
}
function resume() {
  home.value = false
  run()
}
function dismiss() {
  error.value = ''
  notice.value = ''
}
function canvasLevels() {
  guarded(() => {
    const p = props.canvasSource?.()
    if (!p) throw new Error(t('connectLevels'))
    activate(p, 'embedded')
    page.value = 'levels'
  })
}
function changeLevels(levels?: LevelSet, keepStage = false) {
  guarded(() => {
    const next = { ...project.value!, levels: toRaw(levels) }
    if (levels && new Blob([JSON.stringify(next)]).size > maxProjectSize)
      throw new Error('Project > 96 MiB')
    if (!keepStage) levelIndex.value = -1
    change({ levels: next.levels })
  })
}
async function publishModels() {
  if (publishing) return
  const ctrl = (publishing = new AbortController())
  try {
    const p = project.value!
    const { numerical, build, economy, worldKind, bindings } = p
    let levels = p.levels
    if (!levels && p.datasets?.length) {
      const derived = await readLevels(p, ctrl.signal)
      if (derived?.evidence !== 'synthetic') levels = derived
    }
    if (ctrl.signal.aborted) return
    props.publish?.(structuredClone({ numerical, build, economy, worldKind, bindings, levels }))
    notice.value = t('published')
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = String(e)
  } finally {
    if (publishing === ctrl) publishing = undefined
  }
}
function library() {
  stop()
  title.value = ''
  description.value = ''
  genre.value = ''
  error.value = ''
  notice.value = ''
  home.value = true
}
function regenerate(g: Genre) {
  const p = project.value!
  guarded(() => activate(reclassify(p, g, lang.value)))
}
</script>
<template>
  <div class="sim-ui ga" data-analysis-studio @pointerdown.stop @keydown.stop>
    <header class="ga-top">
      <strong>◈ {{ t('analysis') }}</strong>
      <button v-if="!home" @click="library">⌂ {{ t('home') }}</button>
      <button v-if="home && project" @click="resume">← {{ t('back') }}</button>
      <template v-if="!home && project">
        <b class="ga-title" :title="project.profile.title">{{ project.profile.title }}</b>
        <small v-if="saveState" :class="{ warning: saveState === 'failed' }" data-analysis-save>{{
          t(saveState)
        }}</small>
        <span class="ga-fill"></span>
        <button data-analysis-clone @click="activate(project)">{{ t('copy') }}</button>
        <button data-analysis-export @click="download('analysis')">↓ {{ t('export') }}</button>
        <button :disabled="!result" @click="download('report')">↓ {{ t('report') }}</button>
        <button
          v-if="props.publish"
          :disabled="!result"
          data-analysis-publish
          @click="publishModels"
        >
          {{ t('publish') }}
        </button>
        <button v-if="!busy" class="sim-primary" data-analysis-run @click="run">
          ▶ {{ t('run') }}
        </button>
      </template>
      <template v-else>
        <span class="ga-fill"></span>
        <button
          v-if="canvasSource"
          :disabled="!!busy"
          data-analysis-canvas-levels
          @click="canvasLevels"
        >
          {{ t('canvasLevels') }}
        </button>
        <button :disabled="!!busy" @click="load?.click()">↑ {{ t('open') }}</button>
        <input
          ref="load"
          data-analysis-open
          type="file"
          hidden
          accept=".json"
          @change="fileChange($event, 'open')"
        />
      </template>
      <button v-if="busy" data-analysis-busy @click="stop">
        ■ {{ t(busy === 'scan' ? 'scan' : busy === 'open' ? 'loading' : 'busy') }} {{ progress }} ·
        {{ t('stop') }}
      </button>
    </header>
    <div
      v-if="error || notice"
      class="ga-banner"
      :class="{ warning: error }"
      role="status"
      data-analysis-message
    >
      <span>{{ error || notice }}</span
      ><button @click="dismiss">×</button>
    </div>
    <div v-if="home" class="ga-scroll">
      <div class="ga-welcome">
        <div class="ga-lead">
          <div class="ga-kicker">{{ t('new') }}</div>
          <h2>{{ t('intro') }}</h2>
          <p>{{ t('lead') }}</p>
        </div>
        <div class="ga-choices">
          <form class="ga-box" @submit.prevent="create">
            <h3><i>01</i> {{ t('sample') }}</h3>
            <label
              >{{ t('title')
              }}<input
                v-model="title"
                data-analysis-title
                :disabled="!!busy"
                :placeholder="t('eg')"
                maxlength="128"
            /></label>
            <div class="ga-fields">
              <label
                >{{ t('clues')
                }}<input
                  v-model="description"
                  :disabled="!!busy"
                  maxlength="500"
                  :placeholder="t('hint')"
              /></label>
              <label
                >{{ t('primary')
                }}<select v-model="genre" :disabled="!!busy" data-analysis-genre>
                  <option value="">{{ t('auto') }}</option>
                  <option v-for="g in genres" :key="g" :value="g">{{ genreLabel(g, lang) }}</option>
                </select></label
              >
            </div>
            <div v-if="title.trim() || genre || description" data-analysis-profile>
              <span class="ga-tag" v-for="g in auto.genres" :key="g">{{
                genreLabel(g, lang)
              }}</span>
              <p>{{ auto.reason }}</p>
            </div>
            <label v-if="canAI && !genre" class="ga-check"
              ><input v-model="ai" type="checkbox" />{{ t('ai') }}</label
            >
            <button
              class="sim-primary"
              type="submit"
              :disabled="!!busy || !title.trim()"
              data-analysis-create
            >
              {{ t('create') }} →
            </button>
          </form>
          <section class="ga-box ga-source">
            <h3><i>02</i> {{ t('fromRepo') }}</h3>
            <p>{{ t('readOnly') }}</p>
            <p>{{ t('formats') }}</p>
            <small>{{ t('directoryNote') }}</small>
            <div class="ga-fields">
              <button class="sim-primary" :disabled="!!busy" @click="directory?.click()">
                + {{ t('folder') }}
              </button>
              <button :disabled="!!busy" @click="zip?.click()">↑ {{ t('archive') }}</button>
            </div>
            <input
              ref="directory"
              data-analysis-directory
              type="file"
              webkitdirectory
              multiple
              hidden
              @change="fileChange($event, 'folder')"
            />
            <input
              ref="zip"
              data-analysis-zip
              type="file"
              accept=".zip"
              hidden
              @change="fileChange($event, 'zip')"
            />
          </section>
        </div>
        <p class="ga-disclaimer">{{ t('estimates') }}</p>
        <section v-if="saved.length" class="ga-box">
          <h3>{{ t('recent') }} · {{ saved.length }}</h3>
          <div v-for="row in saved" :key="row.id" class="ga-row">
            <button
              data-analysis-saved
              :disabled="!!busy"
              class="ga-recent"
              @click="restore(row.id)"
            >
              {{ row.title }}
            </button>
            <small v-if="row.count">{{ row.count.toLocaleString() }} {{ t('total') }}</small>
            <small>{{ new Date(row.time).toLocaleString() }}</small>
            <button class="danger" :disabled="!!busy" @click="remove(row.id)">
              {{ t(removing === row.id ? 'discard' : 'delete') }}
            </button>
            <button v-if="removing === row.id" @click="removing = ''">{{ t('cancel') }}</button>
          </div>
        </section>
      </div>
    </div>
    <template v-else-if="project">
      <nav class="ga-tabs">
        <button
          v-for="k in tabs"
          :key="k"
          :data-analysis-tab="k"
          :class="{ active: k === page }"
          :aria-pressed="page === k"
          @click="navigate(k)"
        >
          {{ t(k)
          }}<small v-if="k === 'repo'">
            · {{ project.inventory?.facts.length.toLocaleString() }}</small
          >
        </button>
      </nav>
      <!-- Saving an embedded level set assigns a local project ID. Keep the selected subtab. -->
      <div :key="page === 'levels' ? 'levels' : current" class="ga-content">
        <NumericalEditor
          v-if="page === 'numbers'"
          :source="JSON.stringify(project.numerical)"
          @change="change({ numerical: toRaw($event) })"
        />
        <BuildEditor
          v-else-if="page === 'build' && project.build"
          :source="JSON.stringify(project.build)"
          :session-key="current"
          :numerical="project.numerical"
          @change="change({ build: toRaw($event) })"
          @numbers="page = 'numbers'"
        />
        <EconomyWorkspace
          v-else-if="page === 'economy'"
          :project="project"
          @change="change({ economy: toRaw($event) })"
        />
        <div v-else :key="page" class="ga-scroll">
          <AnalysisOverview
            v-if="page === 'overview'"
            :project="project"
            :result="result"
            :lang="lang"
            :partial="!!partial"
            @go="page = $event"
            @change="change"
            @value="editValue"
            @regenerate="regenerate"
          />
          <ImpactView
            v-else-if="page === 'impact'"
            @goal="optimize"
            :project="project"
            :lang="lang"
            @fork="activate"
            @go="page = $event"
          />
          <component
            :is="campaign"
            v-else-if="page === 'campaign' && campaign"
            :project="project"
            :lang="lang"
            @change="change"
          />
          <LevelView
            v-else-if="page === 'levels'"
            :project="project"
            :initial-draft="initialDraft && current === 'embedded'"
            :initial-battle="initialBattle && current === 'embedded'"
            :initial-stage="current === 'embedded' ? initialStage : undefined"
            :lang="lang"
            v-model:index="levelIndex"
            @change="changeLevels"
            @map="useCell"
          />
          <DataExplorer
            v-else-if="page === 'datasets' && project.datasets"
            :tables="project.datasets"
            :targets="allTargets"
            :lang="lang"
            @map="useCell"
          />
          <WorldView
            v-else-if="page === 'world'"
            :config="project.world"
            :bindings="project.bindings"
            :opponent-bindings="opponentBindings(project)"
            :opponent-inputs="result?.frame.opponentInputs"
            :inputs="result?.frame.inputs ?? {}"
            :lang="lang"
            :busy="!!busy"
            :result="result?.world"
            @change="change({ world: $event })"
            @run="run"
          />
          <RepositoryView
            v-else-if="page === 'repo' && project.inventory"
            :inventory="project.inventory"
            :targets="allTargets"
            :linked="project.links"
            :lang="lang"
            @bind="bind"
            @export="download('repo')"
          />
          <CalibrationView
            v-else-if="page === 'calibration'"
            :lang="lang"
            :numerical="project.numerical"
            @change="change({ numerical: $event })"
          />
          <AnalysisTuning
            v-else-if="page === 'tune'"
            :initial-goal="goal"
            :project="project"
            :result="result"
            :report="tuning"
            :busy="!!busy"
            :lang="lang"
            @search="tune"
            @apply="apply"
            @fork="activate"
          />
        </div>
      </div>
    </template>
  </div>
</template>
