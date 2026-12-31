import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  proxyRefs,
  ref,
  shallowRef,
  toRaw,
  watch,
  type InjectionKey
} from 'vue'
import {
  blankBuild,
  buildLimits,
  BuildKernel,
  isAttributeId,
  parseBuild,
  validateBindings,
  selectLoadout
} from '@shared/gameAssets/build/kernel'
import type {
  Component,
  BuildDocument,
  BuildReport,
  Candidate,
  Loadout,
  Modifier,
  Synergy
} from '@shared/gameAssets/build/types'
import type { NumericalDocument, Quantity } from '@shared/gameAssets/simulation/types'
import type { Formula } from '@shared/gameAssets/economy/model'
import { isKey } from '@shared/gameAssets/simulation/numeric'
import { copy, input, nextId, pushHistory } from '../simulation/editor'
import { useBuildText } from './labels'
import { analyzeArchetypes } from '@shared/gameAssets/build/archetypes'

// Regroup real games when only labels/rules or the selected row changed. Never carry
// a matrix across an equipment, formula or simulation edit. Preserve any pinned object.
export function regroupReport(previous: BuildDocument, next: BuildDocument, current: BuildReport) {
  const settings = (d: BuildDocument) =>
    JSON.stringify({
      ...d,
      active: undefined,
      archetypes: undefined,
      revision: undefined,
      notes: undefined,
      title: undefined,
      loadouts: d.loadouts.map((p) => ({ ...p, archetype: undefined, name: undefined }))
    })
  if (settings(previous) !== settings(next)) return
  const loadouts = current.loadouts.map((row, i) => ({ ...row, name: next.loadouts[i]!.name }))
  const active = loadouts.find((r) => r.id === next.active)!
  const result: BuildReport = { ...current, active, loadouts }
  // Locked slots and the collection used by search depend on the active loadout.
  if (previous.active !== next.active) {
    delete result.search
    result.findings = result.findings.filter(
      (f) => !['empty', 'common', 'inactive', 'capped', 'flat'].includes(f.code)
    )
  }
  if (next.archetypes?.length) result.archetypes = analyzeArchetypes(next, result)
  else delete result.archetypes
  return result
}

export const pages = [
  'board',
  'impact',
  'archetypes',
  'network',
  'attributes',
  'slots',
  'components',
  'synergies',
  'bindings',
  'search',
  'matrix',
  'findings',
  'files'
] as const
export type Page = (typeof pages)[number]
export type Group = 'attributes' | 'slots' | 'components' | 'synergies' | 'loadouts'
const clean = (s: string) => s.trim().toLowerCase()
const editKey = (f: Formula, from: string, to: string) =>
  typeof f === 'number' ? f : f.replace(new RegExp('\\b' + from + '\\b(?!\\s*\\()', 'g'), to)
function allEffects(d: BuildDocument) {
  return [
    ...d.components.flatMap((c) => c.effects),
    ...d.synergies.flatMap((b) => b.tiers.flatMap((t) => t.effects))
  ]
}
export function renameBuildId(d: BuildDocument, group: Group, old: string, id: string) {
  if (id === old) return
  if (
    !isKey(id) ||
    (group === 'attributes' && !isAttributeId(id)) ||
    d[group].some((i) => i.id === id)
  )
    throw new Error('invalidId')
  const item = d[group].find((i) => i.id === old)!
  const change = (v: string[]) => v.map((x) => (x === old ? id : x))
  if (group === 'attributes') {
    d.score = editKey(d.score, old, id)
    for (const m of allEffects(d)) {
      if (m.target === old) m.target = id
      if (m.when != null) m.when = editKey(m.when, old, id)
      m.amount = editKey(m.amount, old, id)
    }
    for (const map of [d.bindings.self, d.bindings.other])
      for (const k in map) if (map[k] === old) map[k] = id
  } else if (group === 'slots') {
    for (const c of d.components) c.slots = change(c.slots)
    for (const p of d.loadouts)
      if (p.picks[old]) {
        p.picks[id] = p.picks[old]!
        delete p.picks[old]
      }
    d.settings.locked = change(d.settings.locked ?? [])
  } else if (group === 'components') {
    for (const c of d.components) {
      c.requires = change(c.requires ?? [])
      c.excludes = change(c.excludes ?? [])
    }
    for (const b of d.synergies) b.members = change(b.members)
    for (const p of d.loadouts) {
      for (const k of Object.keys(p.picks)) p.picks[k] = change(p.picks[k]!)
      p.owned = change(p.owned ?? [])
    }
  } else if (group === 'loadouts' && old === d.active) d.active = id
  item.id = id
}
export function download(name: string, v: unknown) {
  const a = document.createElement('a')
  a.download = name + '.json'
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' })
  )
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function setupBuild(
  source: () => string,
  numbers: () => NumericalDocument | undefined,
  persist: (v: BuildDocument) => void
) {
  const l = useBuildText()
  const blank = () => blankBuild(l('build'), l('loadouts') + ' 1')
  const doc = ref<BuildDocument>(blank())
  // A slot edit must not traverse 4096 reactive components and 1024 rules. Keep the
  // two largest subtrees independently reactive, including nested effect changes.
  const componentsJson = computed(() => JSON.stringify(doc.value.components))
  const synergiesJson = computed(() => JSON.stringify(doc.value.synergies))
  const view = computed(() => {
    const source = doc.value
    const entries: string[] = []
    for (const key of Object.keys(source) as (keyof BuildDocument)[]) {
      const value =
        key === 'components'
          ? componentsJson.value
          : key === 'synergies'
            ? synergiesJson.value
            : JSON.stringify(source[key])
      if (value !== undefined) entries.push(JSON.stringify(key) + ':' + value)
    }
    return { raw: '{' + entries.join(',') + '}', source: toRaw(source) }
  })
  const serialized = computed(() => view.value.raw)
  const numerical = computed(numbers)
  const page = ref<Page>('board'),
    selection = ref(''),
    message = ref(''),
    locked = ref(''),
    query = ref('')
  const report = shallowRef<BuildReport>(),
    baseline = shallowRef<BuildReport>()
  const busy = ref(false),
    progress = ref(0),
    phase = ref('search')
  const history = ref<string[]>([]),
    future = ref<string[]>([])
  let last = '',
    saved = '',
    replacing = false,
    worker: Worker | undefined
  const active = computed(() => selectLoadout(doc.value))
  const selectedOpponent = ref('')
  const opponent = computed({
    get() {
      const options = doc.value.loadouts.filter((p) => p.id !== doc.value.active)
      return (options.find((p) => p.id === selectedOpponent.value) ?? options[0])?.id ?? ''
    },
    set(id: string) {
      selectedOpponent.value = id
    }
  })
  const check = computed(() => {
    try {
      const k = new BuildKernel(view.value.source)
      return { resolved: k.resolve(), kernel: k, error: '' }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      return {
        resolved: undefined,
        kernel: undefined,
        error: raw
          .replace('Requirement cycle', l('cycle'))
          .replace('Unknown or duplicate reference', l('unknownRef'))
          .replace('unknown variable', l('unknownVar'))
      }
    }
  })
  const resolved = computed(() => check.value.resolved)
  const error = computed(() => locked.value || check.value.error)
  const linkError = computed(() => {
    if (!numerical.value || error.value) return ''
    try {
      validateBindings(doc.value, numerical.value)
      return ''
    } catch (e) {
      return String(e)
    }
  })
  const kernel = computed(() => check.value.kernel)
  const tags = computed(() => [...new Set(doc.value.components.flatMap((c) => c.tags))])
  const isDirty = computed(() => !!error.value)
  const variables = computed(() => [
    ...doc.value.attributes.map((a) => ({
      id: a.id,
      name: a.name,
      value: resolved.value?.attributes[a.id] ?? a.value
    })),
    { id: 'spent', name: l('spent'), value: resolved.value?.spent ?? 0 },
    { id: 'pieces', name: l('pieces'), value: resolved.value?.selected.length ?? 0 }
  ])
  // Identifiers are unique within a catalog, never across catalogs.
  const index = computed(() => {
    const catalog = (items: Quantity[]) => new Map(items.map((a) => [a.id, a.name]))
    const d = doc.value
    return {
      attributes: catalog(d.attributes),
      slots: catalog(d.slots),
      components: catalog(d.components),
      synergies: catalog(d.synergies),
      loadouts: catalog(d.loadouts)
    }
  })
  const name = (id: string | undefined, group: Group) =>
    id ? (index.value[group].get(id) ?? id) : '—'
  function go(id: Page, selected = '') {
    page.value = id
    selection.value = selected
    query.value = ''
    message.value = ''
  }
  function cancel() {
    worker?.terminate()
    worker = undefined
    busy.value = false
  }
  function invalidate() {
    cancel()
    report.value = undefined
    message.value = ''
  }
  onBeforeUnmount(cancel)
  watch(numbers, invalidate, { deep: true })
  watch(
    source,
    (src) => {
      if (src === saved && last && !locked.value) return
      try {
        const d = src ? parseBuild(src) : blank()
        if (!src || d.id !== doc.value.id) {
          go('board')
          selectedOpponent.value = ''
        }
        locked.value = ''
        last = JSON.stringify(d)
        saved = src
        doc.value = d
        history.value = []
        future.value = []
        invalidate()
        baseline.value = undefined
      } catch (err) {
        invalidate()
        history.value = []
        future.value = []
        baseline.value = undefined
        locked.value = l('importProblem') + ' ' + String(err)
        go('files')
      }
    },
    { immediate: true }
  )
  function commit() {
    const raw = serialized.value
    if (last === raw) return
    if (!replacing) {
      if (last) history.value = pushHistory(history.value, last, 60)
      future.value = []
    }
    replacing = false
    const nextReport =
      report.value && last && !error.value
        ? regroupReport(JSON.parse(last), view.value.source, report.value)
        : undefined
    last = raw
    invalidate()
    report.value = nextReport
    if (!error.value && saved !== raw) {
      saved = raw
      persist(JSON.parse(raw))
    }
  }
  watch(serialized, commit)
  function restore(src: string[], dest: string[]) {
    if (!src.length) return
    dest.push(last)
    replacing = true
    doc.value = JSON.parse(src.pop()!)
    commit()
  }
  function install(d: BuildDocument) {
    if (locked.value) last = saved = ''
    locked.value = ''
    selectedOpponent.value = ''
    baseline.value = undefined
    doc.value = d
    commit()
    go('board')
  }
  async function fromFile(ev: Event) {
    const input = ev.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error(l('fileTooLarge'))
      install(parseBuild(await file.text()))
    } catch (e) {
      message.value = String(e)
    }
  }
  function rename(group: Group, item: Quantity, ev: Event) {
    try {
      const k = input(ev).trim()
      const isOpponent = group === 'loadouts' && item.id === opponent.value
      renameBuildId(doc.value, group, item.id, k)
      if (isOpponent) opponent.value = k
      selection.value = k
    } catch {
      message.value = l('invalidId')
      ;(ev.target as HTMLInputElement).value = item.id
    }
  }
  function canAdd(group: Group, duplicate?: Quantity) {
    const d = doc.value
    if (d[group].length >= buildLimits[group]) return false
    if (group !== 'slots') return true
    const capacity = duplicate && 'capacity' in duplicate ? Number(duplicate.capacity) : 1
    return d.slots.reduce((sum, slot) => sum + slot.capacity, capacity) <= buildLimits.capacity
  }
  function add(group: Group, duplicate?: Quantity) {
    if (!canAdd(group, duplicate)) {
      message.value = l(group) + ' · ' + l('catalogFull')
      return
    }
    const d = doc.value
    const ids = {
      attributes: 'attr',
      components: 'item',
      synergies: 'link',
      slots: 'slot',
      loadouts: 'set'
    }
    const suffix = ' · ' + l('copy')
    const id = nextId(ids[group], d[group]),
      name = duplicate
        ? duplicate.name.slice(0, 256 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
        : l(group) + ' ' + id.slice(ids[group].length)
    const fresh = { id, name }
    const seed = duplicate ? { ...copy(duplicate), id, name } : undefined
    if (group === 'attributes') {
      d.attributes.push(seed ? { value: 0, ...seed } : { ...fresh, value: 0 })
      if (d.attributes.length === 1 && String(d.score) === '0') d.score = id
    }
    if (group === 'slots') d.slots.push({ min: 0, capacity: 1, ...(seed ?? fresh) })
    if (group === 'components')
      d.components.push(
        (seed as Component | undefined) ?? {
          ...fresh,
          tags: [],
          slots: [],
          cost: 0,
          limit: 1,
          effects: []
        }
      )
    if (group === 'synergies')
      d.synergies.push(
        (seed as Synergy | undefined) ?? {
          ...fresh,
          members: d.components.slice(0, 1).map((c) => c.id),
          tags: [],
          match: 'any',
          scope: 'selected',
          stack: 'highest',
          tiers: [{ count: 1, effects: [] }]
        }
      )
    if (group === 'loadouts') {
      d.loadouts.push((seed as Loadout | undefined) ?? { ...fresh, picks: {} })
      d.active = id
    } else go(group, id)
    return id
  }
  function remove(group: Group, item: Quantity) {
    const d = doc.value,
      id = item.id
    if (group === 'loadouts' && d.loadouts.length === 1) {
      message.value = l('tooFew')
      return
    }
    if (!window.confirm(l('removeHint') + ' · ' + item.name)) return
    const filter = (x: string[]) => x.filter((k) => k !== id)
    if (group === 'attributes') {
      const uses = (f: Formula) => editKey(f, id, '0') !== f
      if (
        uses(d.score) ||
        allEffects(d).some(
          (m) => m.target !== id && (uses(m.amount) || (m.when != null && uses(m.when)))
        )
      ) {
        message.value = l('inUse') + ' · ' + item.name
        return
      }
      for (const c of d.components) c.effects = c.effects.filter((m) => m.target !== id)
      for (const b of d.synergies)
        for (const t of b.tiers) t.effects = t.effects.filter((m) => m.target !== id)
      for (const m of [d.bindings.self, d.bindings.other])
        for (const k in m) if (m[k] === id) delete m[k]
    }
    if (group === 'slots') {
      for (const c of d.components) c.slots = filter(c.slots)
      for (const p of d.loadouts) delete p.picks[id]
      d.settings.locked = filter(d.settings.locked ?? [])
    }
    if (group === 'components') {
      for (const c of d.components) {
        c.requires = filter(c.requires ?? [])
        c.excludes = filter(c.excludes ?? [])
      }
      for (const b of d.synergies) b.members = filter(b.members)
      for (const p of d.loadouts) {
        for (const k of Object.keys(p.picks)) p.picks[k] = filter(p.picks[k]!)
        p.owned = filter(p.owned ?? [])
      }
    }
    const i = d[group].findIndex((q) => q.id === id)
    if (i !== -1) d[group].splice(i, 1)
    if (group === 'loadouts' && d.active === id) d.active = d.loadouts[0]!.id
    selection.value = ''
  }

  function insert(id: string, slot?: string, at?: number) {
    const c = doc.value.components.find((v) => v.id === id)
    if (!c || c.collectionOnly) return
    const p = active.value.picks
    const s = doc.value.slots.find(
      (s) =>
        (!slot || slot === s.id) &&
        (!c.slots.length || c.slots.includes(s.id)) &&
        (at != null || (p[s.id]?.length ?? 0) < s.capacity)
    )
    if (!s) {
      message.value = l('full')
      return
    }
    const items = p[s.id] ?? []
    if (at != null) items.splice(at, 1, id)
    else items.push(id)
    p[s.id] = items
  }
  function saveCandidate(row: Candidate) {
    if (!add('loadouts', active.value)) return
    active.value.picks = copy(row.picks)
    go('board')
  }
  function run(mode: 'all' | 'search' | 'matrix' = 'all', stay = false) {
    commit()
    if (error.value || (linkError.value && mode !== 'search')) return
    cancel()
    busy.value = true
    progress.value = 0
    phase.value = mode === 'matrix' ? 'matrix' : 'search'
    message.value = ''
    try {
      const job = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' })
      worker = job
      job.onmessage = ({ data }) => {
        if (job !== worker) return
        if (data.phase) {
          progress.value = data.progress
          phase.value = data.phase
          return
        }
        cancel()
        if (data.error) {
          message.value = data.error
          return
        }
        const next: BuildReport = data.report
        if (mode === 'search' && report.value) {
          next.matrix = report.value.matrix
          next.archetypes = report.value.archetypes
          next.findings.push(
            ...report.value.findings.filter((f) =>
              ['dominant', 'weak', 'draws', 'timeout', 'stalemate'].includes(f.code)
            )
          )
        } else if (mode === 'matrix' && report.value) {
          next.search = report.value.search
          next.findings.push(
            ...report.value.findings.filter((f) =>
              ['capped', 'flat', 'empty', 'common', 'inactive'].includes(f.code)
            )
          )
        }
        report.value = next
        if (
          !stay &&
          mode === 'all' &&
          !['matrix', 'search', 'findings', 'archetypes', 'impact', 'network'].includes(page.value)
        )
          go(next.matrix.length ? 'matrix' : 'search')
      }
      job.onerror = (e) => {
        if (job === worker) {
          cancel()
          message.value = e.message
        }
      }
      job.onmessageerror = () => {
        if (job !== worker) return
        cancel()
        message.value = l('workerError')
      }
      job.postMessage({
        doc: JSON.parse(serialized.value),
        numerical: mode === 'search' || !numerical.value ? undefined : copy(numerical.value),
        search: mode !== 'matrix',
        matrix: mode !== 'search'
      })
    } catch (err) {
      cancel()
      message.value = String(err)
    }
  }
  const api = proxyRefs({
    l,
    doc,
    serialized,
    numerical,
    page,
    selection,
    query,
    message,
    active,
    opponent,
    tags,
    variables,
    report,
    baseline,
    error,
    linkError,
    isDirty,
    locked,
    progress,
    busy,
    phase,
    resolved,
    kernel,
    canUndo: computed(() => history.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
    undo: () => restore(history.value, future.value),
    redo: () => restore(future.value, history.value),
    go,
    commit,
    canAdd,
    add,
    remove,
    insert,
    rename,
    fromFile,
    install,
    blank,
    saveCandidate,
    run,
    cancel,
    name,
    matches: (q: Quantity) => clean(q.name + ' ' + q.id).includes(clean(query.value)),
    effect: (): Modifier => ({
      target: doc.value.attributes[0]!.id,
      op: 'add',
      amount: 0,
      priority: 0
    })
  })
  provide(buildKey, api)
  return api
}
const buildKey: InjectionKey<ReturnType<typeof setupBuild>> = Symbol('build')
export function useBuild() {
  const e = inject(buildKey)
  if (!e) throw new Error('Missing Build System editor')
  return e
}
