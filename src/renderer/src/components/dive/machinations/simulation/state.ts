import { computed, reactive, ref, shallowRef, watch, onBeforeUnmount, nextTick, toRaw } from 'vue'
import {
  numericLimits,
  blankNumerical,
  parseNumerical,
  NumericalKernel,
  type sampleNumerical,
  isKey
} from '@shared/gameAssets/simulation/numeric'
import type { NumericalDocument, Quantity, Calculation } from '@shared/gameAssets/simulation/types'
import { copy, nextId, rename, useSimText, input, downloadFile, pushHistory } from './editor'
import NumericWorker from './numerical.worker?worker'

export type Group = 'inputs' | 'formulas' | 'tables' | 'processes'
export type Tab = Group | 'overview' | 'results' | 'files'
export const groups: Group[] = ['inputs', 'tables', 'formulas', 'processes']
const key = 'artengine.numerical@1.library'
export function useNumerical(source: () => string, write: (d: NumericalDocument) => void) {
  const l = useSimText()
  const blank = () => blankNumerical(l('untitled'))
  const doc = ref<NumericalDocument>(blank())
  const page = ref<Tab>('overview')
  const selection = ref(0)
  const query = ref('')
  const openDetail = ref(-1)
  const modal = ref(false)
  const raw = ref('')
  const locked = ref('')
  const warning = ref('')
  const error = ref('')
  const result = shallowRef<ReturnType<typeof sampleNumerical>>()
  const past = shallowRef<string[]>([]),
    future = shallowRef<string[]>([])
  const library = shallowRef<NumericalDocument[]>([])
  const deleting = ref(-1)
  let serialized = '',
    saved = '',
    echo: string | undefined
  const canUndo = computed(() => !!past.value.length)
  const canRedo = computed(() => !!future.value.length)
  const selectedTable = computed(() => doc.value.tables[selection.value])
  const selectedProcess = computed(() => doc.value.processes[selection.value])
  const section = computed(() =>
    groups.includes(page.value as Group) ? (page.value as Group) : undefined
  )
  // Refresh once per document revision. Reading a reactive table inside a computed
  // would attach the preview to every cell, up to half a million dependencies.
  const values = shallowRef<Record<string, number>>({})
  function preview() {
    try {
      values.value = new NumericalKernel(toRaw(doc.value)).evaluate()
      error.value = ''
    } catch (err) {
      values.value = {}
      error.value = String(err)
    }
  }
  const worker = shallowRef<Worker>()
  function cancel() {
    worker.value?.terminate()
    worker.value = undefined
  }
  function invalidate() {
    result.value = undefined
    cancel()
  }
  onBeforeUnmount(cancel)
  function go(p: Tab, i = 0) {
    page.value = p
    selection.value = i
    query.value = ''
    openDetail.value = -1
    warning.value = ''
    modal.value = false
    // The empty model is only a rendering fallback for unsupported documents.
    // Keep the original text available for repair, including after resetting the draft.
    if (p === 'files') raw.value = locked.value ? source() : JSON.stringify(doc.value, null, 2)
  }
  function load(src: string) {
    if (src === echo) return
    let d: NumericalDocument
    try {
      d = src ? parseNumerical(src) : blank()
      locked.value = ''
    } catch (err) {
      locked.value = String(err)
      d = blank()
    }
    invalidate()
    doc.value = d
    past.value = []
    future.value = []
    preview()
    saved = serialized = JSON.stringify(d)
    echo = src
    go(locked.value ? 'files' : 'overview')
  }
  watch(source, (src) => load(src), { immediate: true })
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(stored)) library.value = stored.map(parseNumerical)
  } catch {
    warning.value = l('failed')
  }
  function save(replace = false) {
    if (locked.value && !replace) return
    preview()
    if (error.value) return
    if (saved === serialized && !locked.value) return
    echo = serialized
    saved = serialized
    write(JSON.parse(serialized))
    locked.value = ''
  }
  function commit(replace = false) {
    if (locked.value && !replace) return
    const after = JSON.stringify(toRaw(doc.value))
    if (after === serialized && !locked.value) return
    if (!locked.value) past.value = pushHistory(past.value, serialized, 40)
    future.value = []
    serialized = after
    invalidate()
    save(replace)
  }
  function update() {
    void nextTick(commit)
  }
  function restore(next: string) {
    serialized = next
    doc.value = JSON.parse(next)
    invalidate()
    save()
    if (section.value)
      selection.value = Math.min(selection.value, Math.max(0, doc.value[section.value].length - 1))
    if (page.value === 'files')
      raw.value = locked.value ? source() : JSON.stringify(doc.value, null, 2)
    openDetail.value = -1
    warning.value = ''
  }
  function undo() {
    if (!canUndo.value) return
    future.value = pushHistory(future.value, serialized, 40)
    const next = past.value.at(-1)!
    past.value = past.value.slice(0, -1)
    restore(next)
  }
  function redo() {
    if (!canRedo.value) return
    past.value = pushHistory(past.value, serialized, 40)
    const next = future.value.at(-1)!
    future.value = future.value.slice(0, -1)
    restore(next)
  }
  function reset() {
    restore(saved)
  }
  function replaceDocument(d: NumericalDocument) {
    doc.value = copy(d)
    commit(true)
    go('overview')
  }
  const full = (g: Group) => doc.value[g].length >= numericLimits[g]
  function add(g: Group) {
    if (full(g)) return
    const d = doc.value
    const n = d[g].length + 1
    const kind = g === 'processes' ? 'process' : g.slice(0, -1)
    const keys = [
      ...d.inputs,
      ...d.formulas,
      ...d.tables,
      ...d.processes,
      ...d.processes.flatMap((p) => p.locals)
    ]
    const q = { id: nextId(kind, keys), name: l(kind) + ' ' + n }
    if (g === 'inputs') d.inputs.push({ ...q, value: 0 })
    if (g === 'formulas') d.formulas.push({ ...q, formula: d.inputs[0]?.id ?? '0' })
    if (g === 'tables')
      d.tables.push({
        ...q,
        columns: [
          { id: 'x', name: 'X' },
          { id: 'y', name: 'Y' }
        ],
        rows: []
      })
    if (g === 'processes')
      d.processes.push({ ...q, locals: [], steps: [], maxIterations: 1, until: 1, success: 1 })
    go(g, n - 1)
    commit()
  }
  function duplicate(g: Group, i: number) {
    if (full(g)) return
    const list = doc.value[g]
    const item = copy(list[i]!)
    item.name += ' · ' + l('copy')
    item.id = nextId(item.id.slice(0, 68) + '_', [
      ...doc.value.inputs,
      ...doc.value.formulas,
      ...doc.value.tables,
      ...doc.value.processes
    ])
    const arr: Quantity[] = list
    arr.splice(i + 1, 0, item)
    go(g, i + 1)
    commit()
  }
  function remove(g: Group, i: number) {
    doc.value[g].splice(i, 1)
    openDetail.value = -1
    selection.value = Math.max(0, Math.min(i, doc.value[g].length - 1))
    commit()
  }
  function id(q: Quantity, e: Event) {
    const el = e.target as HTMLInputElement
    if (!rename(doc.value, q, input(e).trim(), undefined)) {
      el.value = q.id
      warning.value = l('idHint')
      return
    }
    warning.value = ''
    commit()
  }
  function rootId(e: Event) {
    const v = input(e).trim()
    if (!isKey(v)) {
      const el = e.target as HTMLInputElement
      el.value = doc.value.id
      warning.value = l('idHint')
      return
    }
    warning.value = ''
    doc.value.id = v
    commit()
  }
  function curve(q: Calculation, e: Event) {
    const t = doc.value.tables.find((t) => t.id === input(e))
    if (t)
      q.curve = {
        table: t.id,
        x: t.columns[0]!.id,
        y: (t.columns[1] ?? t.columns[0])!.id,
        mode: 'linear'
      }
    else delete q.curve
    commit()
  }
  function search(q: Quantity) {
    return (q.name + ' ' + q.id).toLowerCase().includes(query.value.toLowerCase().trim())
  }
  function openJson(s: string) {
    try {
      const d = parseNumerical(s)
      new NumericalKernel(d).evaluate()
      replaceDocument(d)
    } catch (e) {
      raw.value = s
      warning.value = String(e)
    }
  }
  async function fromFile(event: Event) {
    const el = event.target as HTMLInputElement
    const file = el.files?.[0]
    el.value = ''
    if (!file) return
    try {
      openJson(await file.text())
    } catch (e) {
      warning.value = String(e)
    }
  }
  function store(items: NumericalDocument[]) {
    try {
      localStorage.setItem(key, JSON.stringify(items))
      library.value = items
      deleting.value = -1
      warning.value = ''
    } catch {
      warning.value = l('failed')
    }
  }
  function saveCopy() {
    if (error.value || locked.value) return
    store([copy(doc.value), ...library.value])
  }
  function download() {
    downloadFile(doc.value.id + '.numerical.json', JSON.stringify(doc.value, null, 2))
  }
  function run() {
    commit()
    if (error.value || locked.value) return
    cancel()
    go('results')
    const w = new NumericWorker()
    worker.value = w
    w.onmessage = ({ data }) => {
      if (worker.value !== w) return
      if (data.error) warning.value = data.error
      else result.value = data.result
      cancel()
    }
    w.onerror = (e) => {
      if (worker.value === w) {
        warning.value = e.message
        cancel()
      }
    }
    w.postMessage(JSON.parse(serialized))
  }
  return reactive({
    doc,
    l,
    groups,
    full,
    page,
    selection,
    section,
    query,
    openDetail,
    modal,
    raw,
    locked,
    warning,
    error,
    result,
    canUndo,
    canRedo,
    selectedProcess,
    selectedTable,
    values,
    library,
    deleting,
    worker,
    go,
    commit,
    update,
    undo,
    redo,
    reset,
    replaceDocument,
    blank,
    add,
    duplicate,
    remove,
    id,
    rootId,
    curve,
    search,
    openJson,
    fromFile,
    store,
    saveCopy,
    download,
    run,
    cancel
  })
}
export type NumericEditor = ReturnType<typeof useNumerical>
