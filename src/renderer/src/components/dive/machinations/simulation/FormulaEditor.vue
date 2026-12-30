<script setup lang="ts">
import { ref, computed, nextTick, onBeforeUnmount } from 'vue'
import type { Formula } from '@shared/gameAssets/economy/model'
import type { NumericalDocument, NumberProcess } from '@shared/gameAssets/simulation/types'
import {
  formulaText,
  formulaPreview,
  children,
  withTerms,
  replaceTerm,
  inspectFormula,
  decimal,
  type Term,
  type FormulaVariable
} from '@shared/gameAssets/simulation/formulaTree'
import { parseMxExpression } from '@shared/gameAssets/machinationsV2'
import TermBranch from './TermBranch.vue'
import { fmt, input } from './editor'
import { useBuildText } from '../build/labels'
const props = defineProps<{
  value?: Formula
  title: string
  doc?: NumericalDocument
  variables?: FormulaVariable[]
  index?: number
  process?: NumberProcess
  local?: number
  step?: number
  assignment?: string
  lookup?: boolean
  random?: boolean
  seed?: number
  fallback?: number
}>()
const emit = defineEmits<{ apply: [value: string] }>()
const l = useBuildText()
const dialog = ref<HTMLDialogElement>()
const shown = ref(false)
const draft = ref('')
const path = ref<number[]>([])
const scope = ref<FormulaVariable[]>([])
const scopeIssue = ref('')
const preview = ref({ seed: 2026, offset: 0, inactive: false })
const filter = ref('')
const scale = ref(100)
const undo = ref<string[]>([]),
  redo = ref<string[]>([])
const selectedOp = ref('+')
const constant = ref(1)
const original = () =>
  typeof props.value === 'number'
    ? decimal(props.value)
    : props.value?.trim() || String(props.fallback ?? 0)
const exists = computed(() => Object.fromEntries(scope.value.map((v) => [v.id, v.value])))
const names = computed(() =>
  Object.fromEntries(scope.value.map((v) => [v.id, v.id === 'iteration' ? l('iteration') : v.name]))
)
const refs = computed(() => new Set(draft.value.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? []))
const list = computed(() =>
  scope.value
    .filter((v) => (v.id + ' ' + v.name).toLowerCase().includes(filter.value.toLowerCase()))
    .sort((a, b) => Number(refs.value.has(b.id)) - Number(refs.value.has(a.id)))
)
const sample = computed(() =>
  inspectFormula(
    draft.value,
    exists.value,
    !!props.random,
    preview.value.seed,
    preview.value.offset
  )
)
const issue = computed(() => {
  const err = sample.value.error
  if (!err) return ''
  if (err.includes('unknown variable '))
    return l('unknownVar') + ' · ' + err.split('unknown variable ')[1]
  if (err.includes('Random expressions')) return l('randomError')
  if (err.includes('Non-finite')) return l('nonFinite')
  return l('invalidFormula') + ' · ' + err
})
const current = computed(() => {
  let node = sample.value.root
  for (const i of path.value) node = node ? (children(node)[i] ?? null) : null
  return node
})
const args = computed(() => (current.value ? children(current.value) : []))
const binary = ['+', '-', '*', '/', '%', '^', '>', '>=', '<', '<=', '==', '!=', '&&', '||']
const arities: Record<string, number> = {
  if: 3,
  min: 2,
  max: 2,
  clamp: 3,
  abs: 1,
  round: 1,
  floor: 1,
  ceil: 1,
  sqrt: 1,
  pow: 2,
  log: 1,
  sum: 2,
  mean: 2,
  lerp: 3,
  unary: 1,
  not: 1
}
const operators = computed(() => [
  ...binary,
  ...Object.keys(arities),
  ...(props.random ? ['random', 'randint'] : [])
])
const variadic = computed(
  () =>
    current.value?.t === 'arr' ||
    (current.value?.t === 'call' &&
      ['min', 'max', 'sum', 'mean', 'avg', 'median', 'std', 'variance'].includes(current.value.fn))
)
const display = (key: string) =>
  (({ '*': '×', '/': '÷', '&&': l('and'), '||': l('or') }) as Record<string, string>)[key] ?? l(key)
function readScope() {
  scopeIssue.value = ''
  try {
    const view =
      props.doc && !props.variables
        ? formulaPreview(
            props.doc,
            props.index,
            props.process,
            props.local,
            props.step,
            props.assignment
          )
        : undefined
    preview.value = {
      seed: props.seed ?? view?.seed ?? 2026,
      offset: view?.offset ?? 0,
      inactive: view?.inactive ?? false
    }
    scope.value = (props.variables ?? view?.variables ?? []).map((v) => ({ ...v }))
  } catch (e) {
    scopeIssue.value = String(e)
    scope.value = []
  }
}
async function open() {
  shown.value = true
  draft.value = original()
  undo.value = []
  redo.value = []
  filter.value = ''
  scale.value = 100
  pan.value = undefined
  readScope()
  select([])
  await nextTick()
  dialog.value?.showModal()
  await fit(true)
}
const pan = ref<{ x: number; y: number; left: number; top: number }>()
function startPan(ev: PointerEvent) {
  if (ev.button !== 0 || !(ev.target instanceof Element) || ev.target.closest('button')) return
  const el = ev.currentTarget as HTMLElement
  if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return
  el.setPointerCapture(ev.pointerId)
  pan.value = { x: ev.clientX, y: ev.clientY, left: el.scrollLeft, top: el.scrollTop }
}
function movePan(ev: PointerEvent) {
  const el = ev.currentTarget as HTMLElement
  if (!pan.value || !el.hasPointerCapture(ev.pointerId)) return
  el.scrollLeft = pan.value.left - ev.clientX + pan.value.x
  el.scrollTop = pan.value.top - ev.clientY + pan.value.y
}
async function zoomTo(ev: WheelEvent) {
  if (!ev.ctrlKey && !ev.metaKey) return
  ev.preventDefault()
  const el = ev.currentTarget as HTMLElement
  const bounds = el.getBoundingClientRect()
  const x = ev.clientX - bounds.left,
    y = ev.clientY - bounds.top
  const prev = scale.value
  const left = el.scrollLeft + x,
    top = el.scrollTop + y
  scale.value = Math.max(35, Math.min(150, prev - Math.sign(ev.deltaY) * 5))
  await nextTick()
  el.scrollLeft = (left * scale.value) / prev - x
  el.scrollTop = (top * scale.value) / prev - y
}
async function fit(opening = false) {
  scale.value = 100
  await nextTick()
  const pane = dialog.value?.querySelector<HTMLElement>('.fx-scroll')
  const tree = pane?.querySelector<HTMLElement>('.term-row')
  if (!pane || !tree) return
  scale.value = Math.max(
    opening ? 78 : 35,
    Math.min(
      100,
      Math.floor(
        100 *
          Math.min(
            pane.clientWidth / (tree.offsetWidth + 68),
            pane.clientHeight / (tree.offsetHeight + 68)
          )
      )
    )
  )
  await nextTick()
  pane.scrollLeft = 0
  pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2
}
function close() {
  dialog.value?.close()
  shown.value = false
}
onBeforeUnmount(close)
function select(p: number[]) {
  path.value = p
  const t = current.value
  if (t?.t === 'tern') selectedOp.value = 'if'
  if (t?.t === 'un') selectedOp.value = t.op === '-' ? 'unary' : 'not'
  if (t?.t === 'num') constant.value = t.v
  if (t?.t === 'bin' && binary.includes(t.op)) selectedOp.value = t.op
  else if (t?.t === 'call' && operators.value.includes(t.fn)) selectedOp.value = t.fn
}
function update(value: string, selected: number[] = []) {
  if (draft.value === value) return
  undo.value = [...undo.value.slice(-99), draft.value]
  redo.value = []
  draft.value = value
  select(selected)
}
function travel(src: string[], dest: string[]) {
  if (!src.length) return
  dest.push(draft.value)
  draft.value = src.pop()!
  select([])
}
function insert(next: Term, p = path.value) {
  const root = sample.value.root
  update(formulaText(root ? replaceTerm(root, p, next) : next), p)
  void nextTick(() =>
    dialog.value
      ?.querySelector<HTMLElement>('.term.chosen')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  )
}
function place(p: number[], id: string) {
  if (Object.hasOwn(exists.value, id)) insert({ t: 'id', name: id }, p)
}
function placeNumber() {
  if (!Number.isFinite(constant.value)) return
  insert(parseMxExpression(decimal(constant.value))!)
}
function operate(wrap: boolean) {
  const op = selectedOp.value
  const count = arities[op] ?? 2
  const init = wrap || !args.value.length ? [current.value] : args.value
  const params: Term[] = Array.from(
    { length: count },
    (_, i) =>
      init[i] ?? {
        t: 'num',
        v:
          i === 0 ||
          op === '+' ||
          op === '-' ||
          (op === 'if' && i === 2) ||
          (op === 'clamp' && i === 1)
            ? 0
            : 1
      }
  )
  if (binary.includes(op)) insert({ t: 'bin', op, a: params[0]!, b: params[1]! })
  else if (op === 'unary' || op === 'not')
    insert({ t: 'un', op: op === 'unary' ? '-' : '!', a: params[0]! })
  else insert({ t: 'call', fn: op, args: params })
}
function editArgs(kind: 'swap' | 'add' | 'remove') {
  if (!current.value) return
  const a = args.value.slice()
  if (kind === 'swap') a.reverse()
  if (kind === 'add') a.push({ t: 'num', v: 0 })
  if (kind === 'remove') a.pop()
  insert(withTerms(current.value, a))
}
function reset() {
  update(original())
  readScope()
}
function apply() {
  if (issue.value || scopeIssue.value) return
  emit('apply', draft.value.trim())
  close()
}
</script>
<template>
  <button
    type="button"
    class="formula-open"
    :title="l('editFormula') + ' · ' + title"
    :aria-label="l('editFormula') + ' · ' + title"
    @click.prevent="open"
  >
    <svg
      width="15"
      height="15"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <rect x="1" y="6.5" width="5" height="5" rx="1" />
      <path d="M6 9h3V4h3M9 9v5h3" />
      <rect x="12" y="1.5" width="5" height="5" rx="1" />
      <rect x="12" y="11.5" width="5" height="5" rx="1" />
    </svg>
    <span>{{ l('editFormula') }}</span>
  </button>
  <Teleport to="body">
    <dialog
      v-if="shown"
      ref="dialog"
      class="formula-dialog"
      @cancel.prevent="close"
      @keydown.stop
      @pointerdown.stop
      @wheel.stop
      :aria-label="l('formulaTitle')"
    >
      <section class="fx-page">
        <header>
          <strong>ƒ　{{ l('formulaTitle') }}</strong
          ><span class="fx-sub">{{ title }}</span>
          <div class="fx-gap" />
          <button :disabled="!undo.length" @click="travel(undo, redo)" :title="l('undo')">↶</button>
          <button :disabled="!redo.length" @click="travel(redo, undo)" :title="l('redo')">↷</button>
          <button @click="reset">{{ l('reset') }}</button>
          <button @click="close">{{ l('cancel') }}</button>
          <button class="fx-primary" :disabled="!!issue || !!scopeIssue" @click="apply">
            {{ l('apply') }}
          </button>
        </header>
        <main>
          <section class="fx-body">
            <div class="fx-line">
              <b>{{ l('tree') }}</b>
              <div class="fx-gap" />
              <small>{{ l('scale') }}</small
              ><input
                type="range"
                min="35"
                max="150"
                step="1"
                v-model.number="scale"
                :aria-label="l('scale')"
              />{{ scale }}%<button @click="fit()">{{ l('fit') }}</button>
            </div>
            <div
              class="fx-scroll"
              :class="{ panning: pan }"
              @pointerdown="startPan"
              @pointermove="movePan"
              @lostpointercapture="pan = undefined"
              @wheel="zoomTo"
            >
              <div class="fx-center" :style="{ zoom: scale / 100 }">
                <TermBranch
                  v-if="sample.root"
                  :term="sample.root"
                  :path="[]"
                  :selected="path.join('.')"
                  :trace="sample.trace"
                  :names="names"
                  @select="select"
                  @place="place"
                />
                <span v-else>{{ l('fixText') }}</span>
              </div>
            </div>
            <div class="fx-instructions">{{ l('termHint') }} {{ l('scopeHelp') }}</div>
            <div class="fx-expression">
              <div class="fx-line">
                <b>{{ l('expression') }}</b
                ><small v-if="process || random">{{
                  l(preview.inactive ? 'skipPreview' : 'first')
                }}</small>
                <div class="fx-gap" />
                {{ l(lookup ? 'lookupOnly' : 'result') }} <output>{{ fmt(sample.value) }}</output>
              </div>
              <textarea
                :value="draft"
                maxlength="512"
                :aria-label="l('expression')"
                spellcheck="false"
                @input="update(input($event))"
                @keydown.ctrl.enter.prevent="apply"
              />
              <div v-if="scopeIssue || issue" class="fx-error">{{ scopeIssue || issue }}</div>
            </div>
          </section>
          <aside>
            <div class="fx-controls">
              <div class="fx-line">
                <b>{{ l('constant') }}</b
                ><input
                  type="number"
                  step="any"
                  v-model.number="constant"
                  @keydown.enter="placeNumber"
                  :aria-label="l('constant')"
                /><button @click="placeNumber">{{ l('apply') }}</button>
              </div>
              <div class="fx-line">
                <b>{{ l('operator') }}</b
                ><select v-model="selectedOp" :aria-label="l('operator')">
                  <option v-for="op in operators" :value="op" :key="op">{{ display(op) }}</option>
                </select>
              </div>
              <div class="fx-line">
                <button class="fx-grow" @click="operate(true)">＋ {{ l('wrap') }}</button
                ><button :disabled="!args.length" @click="operate(false)">
                  {{ l('replace') }}
                </button>
              </div>
              <div class="fx-line" v-if="path.length || args.length === 2 || variadic">
                <button v-if="path.length && current" @click="insert(current, path.slice(0, -1))">
                  ↰ {{ l('useChild') }}
                </button>
                <button v-if="args.length === 2" @click="editArgs('swap')">
                  ⇆ {{ l('swap') }}
                </button>
                <button v-if="variadic" @click="editArgs('add')" :title="l('expand')">＋</button
                ><button
                  v-if="variadic"
                  :disabled="args.length < 2"
                  @click="editArgs('remove')"
                  :title="l('reduce')"
                >
                  −
                </button>
              </div>
            </div>
            <div class="fx-filter">
              <div class="fx-line">
                <b>{{ l('scope') }} · {{ list.length }}</b>
                <div class="fx-gap" />
                <small>{{ l('try') }}</small>
              </div>
              <input type="search" :placeholder="l('find')" v-model="filter" />
              <small>{{ l('previewOnly') }}</small>
            </div>
            <div class="fx-vars">
              <div
                class="fx-var"
                :class="{ referenced: refs.has(v.id) }"
                v-for="v in list"
                :key="v.id"
              >
                <button
                  draggable="true"
                  @dragstart="$event.dataTransfer?.setData('application/x-formula-variable', v.id)"
                  @click="place(path, v.id)"
                  :title="l('pick') + ' · ' + v.name"
                >
                  <b>{{ names[v.id] }}</b
                  ><code>{{ v.id }}</code>
                </button>
                <input
                  type="number"
                  step="any"
                  :value="v.value"
                  :aria-label="v.name"
                  @input="v.value = Number(input($event))"
                />
              </div>
            </div>
          </aside>
        </main>
      </section>
    </dialog>
  </Teleport>
</template>
<style scoped>
.formula-open.formula-open {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  flex-shrink: 0;
  cursor: pointer;
  color: var(--primary, #32bba9);
  vertical-align: middle;
  white-space: nowrap;
}
.formula-dialog {
  --fx: color-mix(in srgb, #13a895 77%, var(--text));
  --fx-blue: color-mix(in srgb, #4990dd 71%, var(--text));
  --fx-gold: color-mix(in srgb, #c28832 75%, var(--text));
  width: min(1360px, 95vw);
  height: min(850px, 93vh);
  max-width: none;
  max-height: none;
  padding: 0;
  margin: auto;
  overflow: hidden;
  background: var(--bg-panel, var(--bg-input));
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 20px 90px #0006;
  font:
    13px/1.45 system-ui,
    sans-serif;
}
.formula-dialog::backdrop {
  background: rgb(6 9 14/0.52);
}
.fx-page,
.fx-page * {
  box-sizing: border-box;
  min-width: 0;
}
.fx-page,
.fx-body,
aside,
.fx-controls,
.fx-filter {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.fx-page {
  height: 100%;
}
.fx-page :is(button, input, textarea, select) {
  background: var(--bg-input);
  color: inherit;
  font: inherit;
  line-height: 1.5;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 6px 9px;
  outline: none;
}
.fx-page button {
  cursor: pointer;
  white-space: nowrap;
}
.fx-page :is(button:hover:not(:disabled), input:focus, textarea:focus, select:focus) {
  border-color: var(--fx);
}
.fx-page button:disabled {
  opacity: 0.4;
  cursor: default;
}
.fx-page .fx-primary {
  color: white;
  background: #117f72;
  border-color: transparent;
  padding-inline: 20px;
}
.fx-body > .fx-line input[type='range'] {
  width: 125px;
  padding: 0;
  min-height: 0;
}
.fx-body > .fx-line button {
  padding: 3px 8px;
}
.fx-line,
header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
header {
  border-bottom: 1px solid var(--border);
  padding: 13px 17px;
}
header strong {
  font-size: 15px;
}
.fx-sub {
  max-width: 40%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fx-gap,
.fx-grow,
.fx-controls :is(input, select) {
  flex: 1;
}
.fx-page main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(260px, 30%, 328px);
  min-height: 0;
  flex: 1;
}
.fx-body > .fx-line,
.fx-expression,
.fx-controls,
.fx-filter {
  padding: 12px 16px;
}
.fx-scroll {
  min-height: 0;
  flex: 1;
  overflow: auto;
  border-block: 1px solid var(--border);
  background:
    radial-gradient(circle, color-mix(in srgb, var(--text) 11%, transparent) 1px, transparent 1.5px)
      0 0/20px 20px,
    var(--bg-app, var(--bg-input));
}
.fx-scroll.panning {
  cursor: grabbing;
  user-select: none;
}
.fx-center {
  width: max-content;
  min-width: 100%;
  min-height: 100%;
  padding: 26px;
  display: grid;
  place-content: center;
}
.fx-instructions,
.fx-page small,
.fx-sub {
  font-size: 12px;
  opacity: 0.72;
}
.fx-instructions {
  padding: 10px 16px 0;
}
.fx-expression textarea {
  width: 100%;
  margin-top: 8px;
  min-height: 68px;
  max-height: 150px;
  resize: vertical;
  font:
    14px/1.6 ui-monospace,
    monospace;
}
.fx-expression output {
  color: var(--fx);
  font-size: 18px;
  font-weight: 600;
}
.fx-error {
  color: #ec915a;
  font-size: 12px;
  overflow-wrap: anywhere;
}
aside {
  border-left: 1px solid var(--border);
}
.fx-controls,
.fx-filter {
  gap: 9px;
  border-bottom: 1px solid var(--border);
}
.fx-vars {
  flex: 1;
  overflow: auto;
  padding: 6px 12px;
}
.fx-var {
  display: grid;
  grid-template-columns: 1fr 37%;
  align-items: center;
  gap: 6px;
  padding: 3px 0;
}
.fx-var button {
  display: grid;
  text-align: left;
  border-color: transparent;
  background: transparent;
}
.fx-var button > * {
  overflow: hidden;
  text-overflow: ellipsis;
}
.fx-var code {
  font-size: 11px;
  opacity: 0.6;
}
.fx-var.referenced button {
  border-color: color-mix(in srgb, var(--fx) 45%, var(--border));
  background: color-mix(in srgb, var(--fx) 8%, transparent);
}
.fx-var b {
  font-size: 12px;
  color: var(--fx-blue);
}
.fx-var input {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 710px) {
  .fx-page main {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(360px, 1fr) 230px;
    overflow: auto;
  }
  .fx-vars {
    flex: none;
  }
  .fx-page aside {
    overflow: auto;
  }
}
</style>
