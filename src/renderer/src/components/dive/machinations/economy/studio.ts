import type { BuildDocument } from '@shared/gameAssets/build/types'
import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  proxyRefs,
  ref,
  shallowRef,
  watch,
  type InjectionKey
} from 'vue'
import { useI18n } from 'vue-i18n'
import { createEmptyMxDocument, type MxDocument } from '@shared/gameAssets/machinationsV2'
import { labelIndex } from './signalLabels'
import { validatePlan } from '@shared/gameAssets/economy/plan'
import { blankEconomy } from '@shared/gameAssets/economy/templates'
import { nativePlan } from '@shared/gameAssets/economy/native'
import type { EconomyPlan, Experiment } from '@shared/gameAssets/economy/model'
import type { TraceFilter } from '@shared/gameAssets/economy/analysis'
import type { SweepReport, SweepRequest } from '@shared/gameAssets/economy/sweep'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import { resolveSources } from '@shared/gameAssets/simulation/validate'
import type { SearchReport, SearchSpec } from '@shared/gameAssets/simulation/optimize'
import type { BalanceSpec, BalanceReport } from '@shared/gameAssets/simulation/balance'
import type { Explanation } from '@shared/gameAssets/simulation/probe'
import { useModelStore } from './modelStore'
import EconomyWorker from './economy.worker?worker'

export const pages = [
  'overview',
  'insights',
  'resources',
  'catalog',
  'rules',
  'simulation',
  'settings',
  'results',
  'ledger',
  'model'
] as const
export type Page = (typeof pages)[number]
export type Mode = 'single' | 'experiment' | 'summary' | 'compare'
export interface CanvasTools {
  target: HTMLElement | null
  title: string
  status: string
  missing: boolean
  running: boolean
  blocked: boolean
  publish: () => void
  close: () => void
}
export interface WorkerInput {
  plan: EconomyPlan
  native?: MxDocument
  numerical?: NumericalDocument
  build?: BuildDocument
  search?: SearchSpec
  comparison?: BalanceSpec
  inspect?: { transaction: string; scenario: string; seed: number }
  mode: Mode
  scan?: SweepRequest
}
export type WorkerOutput =
  | { progress: number }
  | { error: string }
  | { results: Experiment[] }
  | { report: SweepReport }
  | { search: SearchReport }
  | { comparison: BalanceReport }
  | { explanation: Explanation }
export const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
export function nextId(base: string, keys: string[]) {
  const used = new Set(keys)
  let i = 1
  while (used.has(base + i)) i++
  return base + i
}
export const field = (e: Event) => (e.target as HTMLInputElement).value
export const numeric = (e: Event) => (e.target as HTMLInputElement).valueAsNumber
export const fmt = (v: number | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { maximumFractionDigits: 6 })
export function download(name: string, content: string) {
  const blob = new Blob([content], {
    type: name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json'
  })
  const el = document.createElement('a')
  const url = URL.createObjectURL(blob)
  el.href = url
  el.download = name
  el.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
export function createEconomyStudio() {
  const { t, locale } = useI18n()
  const l = (key: string, values?: Record<string, string | number>) =>
    t('mx.eco.' + key, values ?? {})
  const lang = computed(() => (locale.value.toLowerCase().startsWith('zh') ? 'zh' : 'en'))
  const store = useModelStore()
  const doc = computed(() => store.native.value ?? createEmptyMxDocument())
  const attached = store.model
  const issues = computed(() => (attached.value ? validatePlan(attached.value) : []))
  const fallback = blankEconomy(lang.value)
  const plan = computed(() => (attached.value && !issues.value.length ? attached.value : fallback))
  const root = computed(() => plan.value.modules.find((m) => !m.parent)!.id)
  const page = ref<Page>('overview')
  const choosing = ref(false)
  const selected = ref('')
  const ruleFocus = ref<{ module: string; rule?: string; tier?: string }>()
  function openRules(module: string, rule?: string, tier?: string) {
    ruleFocus.value = { module, rule, tier }
    page.value = 'rules'
  }
  const parent = ref('')
  const filter = ref<TraceFilter>({})
  const error = store.problem
  const busy = ref(false)
  const progress = ref(0)
  const results = shallowRef<Experiment[]>([])
  const explanation = shallowRef<Explanation>()
  const comparison = shallowRef<BalanceReport>()
  const insight = ref<'path' | 'explain' | 'compare' | 'search'>('path')
  const focusAction = ref('')
  const sourceFocus = ref<{ table: string; row?: string; field?: string }>()
  function openTable(table: string, row?: string, field?: string) {
    sourceFocus.value = { table, row, field }
    page.value = 'catalog'
  }
  function follow(id: string) {
    focusAction.value = id
    insight.value = 'path'
    page.value = 'insights'
  }
  function explain(transaction: string) {
    const current = sample.value
    if (!current) return
    explanation.value = undefined
    page.value = 'insights'
    insight.value = 'explain'
    run('single', undefined, undefined, {
      inspect: { transaction, seed: current.seed, scenario: current.scenario }
    })
  }
  function balance(spec: BalanceSpec) {
    comparison.value = undefined
    insight.value = 'compare'
    page.value = 'insights'
    run('experiment', undefined, undefined, { comparison: spec })
  }
  const searchResult = shallowRef<SearchReport>()
  const report = shallowRef<SweepReport>()
  const viewed = ref('')
  const result = computed(
    () => results.value.find((s) => s.scenario === viewed.value) ?? results.value[0]
  )
  const sample = computed(() => result.value?.sample)
  const lastMode = ref<Mode>('experiment')
  const isNative = computed(() => plan.value.drivers.some((d) => d.kind === 'mx'))
  const liveNative = computed(() =>
    store.native.value ? { ...store.native.value, economy: undefined } : undefined
  )
  const useMechanics = computed(() => isNative.value || !!plan.value.simulation?.mechanics)
  const numbers = store.numerical
  const build = store.build
  const sourceError = computed(() => {
    if (store.sourceError.value) return store.sourceError.value
    if (isNative.value && !store.native.value) return l('needMechanics')
    try {
      if (plan.value.simulation)
        resolveSources(plan.value.simulation, {
          native: liveNative.value,
          numerical: numbers.value,
          build: build.value
        })
      return ''
    } catch (err) {
      return String(err)
    }
  })
  const labels = computed(() => labelIndex(plan.value, numbers.value))
  function signalName(key: string, kind?: string) {
    const name = labels.value.label(key, kind)
    if (name !== key) return name
    if (kind === 'metric' && key === 'bestWave') return l('metric_bestWave')
    if (kind === 'attribute' && key === 'team') return l('team')
    if (kind === 'policy' && key === 'budget') return l('budget')
    return key
  }
  const formulaWords = new Set([
    'floor',
    'ceil',
    'round',
    'max',
    'min',
    'abs',
    'pow',
    'random',
    'sqrt',
    'tick',
    'period',
    'day',
    'run',
    'battle',
    'wave',
    'player'
  ])
  const displayFormula = (value: string | number) =>
    labels.value.expression(value, (id) => (formulaWords.has(id) ? l('expr_' + id) : id))
  const resourceName = (id: string) => plan.value.resources.find((r) => r.id === id)?.name ?? id
  const moduleName = (id: string) => plan.value.modules.find((m) => m.id === id)?.name ?? id
  const scenarioName = (id: string) =>
    plan.value.scenarios.find((s) => s.id === id)?.name ?? l('baseline')
  const scenario = computed(() => plan.value.settings.scenario ?? 'baseline')
  const focusResource = computed(
    () => plan.value.settings.track ?? plan.value.resources[0]?.id ?? ''
  )
  const activeModule = computed(
    () =>
      plan.value.modules.find((m) => m.id === selected.value) ??
      plan.value.modules.find((m) => m.id === root.value)!
  )
  const dataKey = computed(() => {
    const p = plan.value
    return JSON.stringify([
      {
        ...p,
        overview: undefined,
        catalog: undefined,
        eventNames: undefined,
        modules: p.modules.map((m) => ({
          ...m,
          references: undefined,
          x: undefined,
          y: undefined,
          name: undefined,
          description: undefined
        }))
      },
      useMechanics.value ? liveNative.value : null,
      numbers.value,
      build.value,
      sourceError.value
    ])
  })
  let worker: Worker | undefined
  function cancel() {
    worker?.terminate()
    worker = undefined
    busy.value = false
  }
  onBeforeUnmount(cancel)
  watch(
    dataKey,
    () => {
      cancel()
      results.value = []
      report.value = undefined
      searchResult.value = undefined
      explanation.value = undefined
      comparison.value = undefined
      progress.value = 0
      filter.value = {}
      const has = (key: string) => plan.value.modules.some((m) => m.id === key)
      if (!has(parent.value)) parent.value = root.value
      if (!has(selected.value)) selected.value = parent.value
    },
    { immediate: true, flush: 'sync' }
  )
  function update(next: EconomyPlan) {
    const errors = validatePlan(next)
    if (errors.length) {
      error.value = errors.slice(0, 3).join(' · ')
      return false
    }
    if (JSON.stringify(attached.value) !== JSON.stringify(next)) {
      store.update(next)
    }
    error.value = ''
    return true
  }
  function edit(fn: (p: EconomyPlan) => void) {
    try {
      const draft = copy(plan.value)
      fn(draft)
      return update(draft)
    } catch (e) {
      error.value = String(e)
      return false
    }
  }
  function load(next: EconomyPlan) {
    if (!update(next)) return false
    page.value = 'overview'
    parent.value = root.value
    selected.value = next.modules.find((m) => m.parent === root.value)?.id ?? root.value
    choosing.value = false
    return true
  }
  function template(key: 'empty' | 'native') {
    try {
      const p = key === 'native' ? nativePlan(doc.value, lang.value) : blankEconomy(lang.value)
      if (key === 'native' && !p.resources.length) throw new Error(l('noPools'))
      load(p)
    } catch (e) {
      error.value = String(e)
    }
  }
  function trace(f: TraceFilter) {
    filter.value = f
    page.value = 'ledger'
  }
  function viewModule(id: string, enter = false) {
    const m = plan.value.modules.find((m) => m.id === id)
    if (!m) return
    selected.value = id
    parent.value = enter ? id : (m.parent ?? root.value)
    page.value = 'overview'
  }
  function run(
    mode: Mode = 'experiment',
    scan?: SweepRequest,
    search?: SearchSpec,
    extra: Pick<WorkerInput, 'inspect' | 'comparison'> = {}
  ) {
    cancel()
    progress.value = 0
    error.value = ''
    if (!attached.value || issues.value.length) return
    if (search) searchResult.value = undefined
    if (sourceError.value) {
      error.value = sourceError.value
      return
    }
    try {
      const job = new EconomyWorker()
      worker = job
      busy.value = true
      job.onmessage = ({ data }: MessageEvent<WorkerOutput>) => {
        if (job !== worker) return
        if ('progress' in data) {
          progress.value = data.progress
          return
        }
        cancel()
        if ('error' in data) {
          error.value = data.error
          return
        }
        if ('comparison' in data) {
          comparison.value = data.comparison
          return
        }
        if ('explanation' in data) {
          explanation.value = data.explanation
          return
        }
        if ('search' in data) {
          searchResult.value = data.search
          return
        }
        if ('report' in data) {
          report.value = data.report
          return
        }
        explanation.value = undefined
        results.value = data.results
        lastMode.value = mode
        viewed.value = scenario.value
        if (
          page.value !== 'simulation' &&
          page.value !== 'insights' &&
          (page.value !== 'ledger' || mode === 'compare' || mode === 'summary')
        )
          page.value = 'results'
      }
      job.onerror = (event) => {
        if (worker !== job) return
        cancel()
        error.value = event.message || l('workerError')
      }
      job.postMessage(
        copy({
          plan: plan.value,
          native: useMechanics.value ? liveNative.value : undefined,
          numerical: numbers.value,
          build: build.value,
          search,
          ...extra,
          mode,
          scan
        })
      )
    } catch (e) {
      cancel()
      error.value = String(e)
    }
  }
  return proxyRefs({
    doc,
    numbers,
    build,
    comparison,
    explanation,
    insight,
    follow,
    focusAction,
    explain,
    balance,
    openTable,
    sourceFocus,
    liveNative,
    sourceError,
    searchResult,
    plan,
    root,
    attached,
    issues,
    lang,
    page,
    choosing,
    selected,
    parent,
    filter,
    error,
    busy,
    progress,
    results,
    report,
    result,
    sample,
    scenario,
    viewed,
    activeModule,
    lastMode,
    focusResource,
    canUndo: store.canUndo,
    canRedo: store.canRedo,
    undo: store.undo,
    redo: store.redo,
    isNative,
    resourceName,
    signalName,
    displayFormula,
    moduleName,
    scenarioName,
    l,
    load,
    edit,
    template,
    trace,
    ruleFocus,
    openRules,
    viewModule,
    run,
    cancel,
    detach: () => {
      cancel()
      store.update(undefined)
      choosing.value = false
      error.value = ''
      page.value = 'overview'
    }
  })
}

const key: InjectionKey<ReturnType<typeof createEconomyStudio>> = Symbol('economy-studio')
export function provideEconomy() {
  const studio = createEconomyStudio()
  provide(key, studio)
  return studio
}
export function useEconomy() {
  const studio = inject(key)
  if (!studio) throw new Error('Missing economy studio')
  return studio
}
