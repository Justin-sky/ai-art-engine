import { parseBuild } from '@shared/gameAssets/build/kernel'
import { computed, ref, watch } from 'vue'
import {
  getMxSimulationDoc,
  mxIdentifier,
  parseMxDocumentJson
} from '@shared/gameAssets/machinationsV2'
import { parseNumerical, ensure } from '@shared/gameAssets/simulation/numeric'
import type {
  SimulationProfile,
  SimulationInputs,
  ProcessLink,
  Decision,
  DropPool
} from '@shared/gameAssets/simulation/types'
import { resolveSources } from '@shared/gameAssets/simulation/validate'
import { validatePlan } from '@shared/gameAssets/economy/plan'
import { useEconomy, copy, nextId } from './studio'
import { useSimText } from '../simulation/editor'

export const sections = [
  'mapping',
  'bindings',
  'mechanics',
  'drop',
  'policy',
  'profile',
  'feedback',
  'search'
] as const
export type JointSection = (typeof sections)[number]
const blank = (): SimulationProfile => ({ schema: 'simulation@1' })
const init = (s?: SimulationProfile) => JSON.stringify(s ?? blank())
export function useJoint() {
  const e = useEconomy()
  const l = useSimText()
  const tab = ref<JointSection>('mapping')
  const message = ref('')
  const config = ref<SimulationProfile>(blank())
  const raw = ref('')
  const expanded = ref(false)
  const original = computed(() => init(e.plan.simulation))
  const rawStart = ref('')
  function reset() {
    config.value = JSON.parse(original.value)
    message.value = ''
    raw.value = rawStart.value = JSON.stringify(config.value, null, 2)
  }
  watch(original, reset, { immediate: true })
  const dirty = computed(
    () =>
      init(config.value) !== original.value ||
      (tab.value === 'profile' && raw.value !== rawStart.value)
  )
  const rawDirty = computed(() => tab.value === 'profile' && rawStart.value !== raw.value)
  function select(next: JointSection) {
    if (rawDirty.value) {
      message.value = l('modified')
      return
    }
    message.value = ''
    if (next === 'profile') raw.value = rawStart.value = JSON.stringify(config.value, null, 2)
    tab.value = next
  }
  function apply(run = false) {
    try {
      const s: SimulationProfile = rawDirty.value ? JSON.parse(raw.value) : copy(config.value)
      const next = { ...e.plan, simulation: s }
      const problems = validatePlan(next)
      ensure(!problems.length, problems.slice(0, 4).join(' · '))
      resolveSources(s, { native: e.liveNative, numerical: e.numbers, build: e.build })
      if (
        !e.edit((p) => {
          p.simulation = s
        })
      )
        return
      reset()
      if (run) {
        tab.value = 'feedback'
        e.run()
      }
    } catch (err) {
      message.value = String(err)
    }
  }
  function clear() {
    if (
      e.edit((p) => {
        delete p.simulation
      })
    ) {
      reset()
      expanded.value = false
    }
  }
  const live = computed<SimulationInputs>(() => ({
    numerical: e.numbers,
    native: e.liveNative,
    build: e.build
  }))
  const num = computed(() => e.numbers ?? config.value.snapshot?.numerical)
  const mx = computed(() => e.liveNative ?? config.value.snapshot?.native)
  const graph = computed(() => (mx.value ? getMxSimulationDoc(mx.value) : undefined))
  const nodes = computed(
    () => graph.value?.nodes.map((n) => ({ id: n.id, name: n.label || n.kind })) ?? []
  )
  const pools = computed(
    () =>
      graph.value?.nodes
        .filter((n) => n.kind === 'pool')
        .map((n) => ({ id: n.id, name: n.label })) ?? []
  )
  const params = computed(
    () =>
      graph.value?.params
        .filter((p) => p.updateMode !== 'each_step')
        .map((p) => ({ id: mxIdentifier(p.name), name: p.name })) ?? []
  )
  const edges = computed(() => graph.value?.edges.map((v) => ({ id: v.id, name: v.formula })) ?? [])
  const outputs = computed(() => [...(num.value?.inputs ?? []), ...(num.value?.formulas ?? [])])
  const rules = computed(() =>
    e.plan.rules.filter((r) => !r.delay && !r.postings.some((x) => x.recipient))
  )
  const options = computed(() => e.plan.rules.filter((r) => !r.delay && !r.on))
  const baseVars = computed(() => [
    ...e.plan.resources,
    ...(e.plan.states ?? []),
    ...e.plan.params.map((p) => ({ id: p.key, name: p.name })),
    ...['tick', 'day', 'period', 'owner', 'players', 'wave', 'battle', 'run'].map((id) => ({
      id,
      name: ''
    }))
  ])
  const vars = computed(() => [
    ...baseVars.value,
    ...Object.keys(config.value.outputs ?? {}).map((id) => ({ id, name: '' }))
  ])
  const states = computed(() => e.plan.states ?? [])
  const keys: (keyof SimulationInputs)[] = ['numerical', 'native', 'build']
  function pin(k: keyof SimulationInputs) {
    const value = live.value[k]
    if (value) config.value.snapshot = { ...config.value.snapshot, [k]: copy(value) }
  }
  function unpin(k: keyof SimulationInputs) {
    if (!config.value.snapshot) return
    delete config.value.snapshot[k]
    if (!Object.keys(config.value.snapshot).length) delete config.value.snapshot
  }
  async function load(k: keyof SimulationInputs, ev: Event) {
    const el = ev.target as HTMLInputElement
    const file = el.files?.[0]
    el.value = ''
    if (!file) return
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error(e.l('tooLarge'))
      const value = JSON.parse(await file.text())
      if (k === 'native')
        ensure(
          value?.schema === 'mx@2' &&
            !value.economy &&
            Array.isArray(value.nodes) &&
            Array.isArray(value.edges),
          l('mxMissing')
        )
      config.value.snapshot = {
        ...config.value.snapshot,
        [k]:
          k === 'native'
            ? parseMxDocumentJson(value)
            : k === 'build'
              ? parseBuild(value)
              : parseNumerical(value)
      }
      message.value = ''
    } catch (err) {
      message.value = String(err)
    }
  }
  function nextRule() {
    return rules.value.find(
      (r) =>
        !config.value.processes?.some((p) => p.rule === r.id) &&
        !config.value.drops?.some((p) => p.rule === r.id)
    )
  }
  function addProcess() {
    const rule = nextRule()?.id
    const proc = num.value?.processes[0]
    if (!proc) return
    const row: ProcessLink = { process: proc.id, ...(rule ? { rule } : { check: e.root }) }
    ;(config.value.processes ??= []).push(row)
  }
  function switchAction(item: ProcessLink, check: boolean) {
    if (check) {
      delete item.rule
      item.check = e.root
    } else {
      delete item.check
      delete item.payload
      item.rule = nextRule()?.id ?? ''
    }
  }
  function addDrop() {
    const rule = nextRule()?.id
    if (!rule) return
    const d: DropPool = { rule, prizes: [], reset: 'player' }
    addPrize(d)
    ;(config.value.drops ??= []).push(d)
  }
  function addPrize(d: DropPool) {
    d.prizes.push({
      id: nextId(
        'prize',
        d.prizes.map((p) => p.id)
      ),
      weight: 1,
      grants: {}
    })
  }
  function addPolicy() {
    const d: Decision = {
      id: nextId('policy', config.value.policies?.map((x) => x.id) ?? []),
      mode: 'best',
      options: []
    }
    ;(config.value.policies ??= []).push(d)
    addOption(d)
  }
  function addOption(d: Decision) {
    const rule = options.value.find(
      (r) => !config.value.policies?.some((p) => p.options.some((o) => o.rule === r.id))
    )?.id
    if (rule) d.options.push({ rule, score: 1 })
  }
  function addMechanics() {
    config.value.mechanics = { module: e.root, at: 0, every: 1, pools: {} }
  }
  function addSignal() {
    const m = config.value.mechanics
    if (m && states.value.length && nodes.value.length)
      (m.observations ??= []).push({
        kind: 'value',
        id: nodes.value[0]!.id,
        state:
          states.value.find((s) => !m.observations?.some((v) => v.state === s.id))?.id ??
          states.value[0]!.id
      })
  }
  function addInteraction() {
    const m = config.value.mechanics
    if (m && nodes.value.length) (m.interactions ??= []).push({ node: nodes.value[0]!.id, when: 1 })
  }
  watch(
    () => e.sample?.simulation,
    (s, old) => {
      if (s && s !== old && !dirty.value && tab.value !== 'search') select('feedback')
    }
  )
  return {
    e,
    l,
    config,
    tab,
    select,
    raw,
    rawDirty,
    message,
    expanded,
    reset,
    dirty,
    apply,
    clear,
    keys,
    live,
    num,
    mx,
    graph,
    nodes,
    pools,
    params,
    edges,
    outputs,
    rules,
    options,
    baseVars,
    vars,
    states,
    pin,
    unpin,
    load,
    nextRule,
    addProcess,
    switchAction,
    addDrop,
    addPrize,
    addPolicy,
    addOption,
    addMechanics,
    addSignal,
    addInteraction
  }
}
