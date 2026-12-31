<script setup lang="ts">
import FormulaEditor from './FormulaEditor.vue'
import ProcessReplay from './ProcessReplay.vue'
import { computed, nextTick, ref } from 'vue'
import type { ProcessResult, Values } from '@shared/gameAssets/simulation/numeric'
import { useBuildText } from '../build/labels'
import type {
  NumericalDocument,
  NumberProcess,
  ProcessStep,
  Quantity
} from '@shared/gameAssets/simulation/types'
import { useSimText, copy, nextId, move, rename, input } from './editor'
const props = defineProps<{
  doc: NumericalDocument
  process: NumberProcess
  values: Values
  result?: ProcessResult
}>()
const emit = defineEmits<{ change: []; patch: [fields: Partial<NumberProcess>] }>()
const l = useSimText()
const message = ref('')
const bt = useBuildText()
const query = ref('')
const strip = ref<HTMLElement>()
async function locate(index: number) {
  query.value = ''
  await nextTick()
  const owner = strip.value?.closest('.sim-card')
  const el = owner?.querySelector<HTMLElement>('[data-process-step="' + index + '"]')
  el?.scrollIntoView({ block: 'center', inline: 'nearest' })
  el?.querySelector('input')?.focus({ preventScroll: true })
}
const keyword = computed(() => query.value.trim().toLowerCase())
const locals = computed(() =>
  props.process.locals
    .map((q, i) => ({ q, i }))
    .filter(
      ({ q }) =>
        !keyword.value || [q.name, q.id, q.initial].join(' ').toLowerCase().includes(keyword.value)
    )
)
const steps = computed(() =>
  props.process.steps
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => {
      if (!keyword.value) return true
      const writes = Object.entries(s.set).flatMap(([key, value]) => [
        key,
        props.process.locals.find((v) => v.id === key)?.name,
        value
      ])
      return [i + 1, s.name, s.when, ...writes].join(' ').toLowerCase().includes(keyword.value)
    })
)
function localId(q: Quantity, e: Event) {
  message.value = ''
  if (!rename(props.doc, q, input(e).trim(), props.process)) {
    ;(e.target as HTMLInputElement).value = q.id
    message.value = l('idHint')
    return
  }
  emit('change')
}
function local() {
  query.value = ''
  const p = props.process
  const id = nextId('value', [...props.doc.inputs, ...props.doc.formulas, ...p.locals])
  p.locals.push({ id, name: l('local') + ' ' + (p.locals.length + 1), initial: 0 })
  emit('change')
}
function remove(i: number) {
  const id = props.process.locals[i]!.id
  emit('patch', {
    locals: props.process.locals.filter((_, j) => i !== j),
    steps: props.process.steps.map((s) => {
      if (!Object.hasOwn(s.set, id)) return s
      const set = { ...s.set }
      delete set[id]
      return { ...s, set }
    })
  })
}
function changeStep(i: number, duplicate: boolean) {
  const steps = props.process.steps.slice()
  if (duplicate) steps.splice(i + 1, 0, copy(steps[i]!))
  else steps.splice(i, 1)
  emit('patch', { steps })
}
function addStep() {
  query.value = ''
  const p = props.process
  const f = p.locals[0]
  p.steps.push({ name: l('step') + ' ' + (p.steps.length + 1), set: f ? { [f.id]: f.id } : {} })
  emit('change')
}
function write(step: ProcessStep, old?: string, ev?: Event) {
  const key = ev ? input(ev) : props.process.locals.find((q) => !Object.hasOwn(step.set, q.id))?.id
  if (!key) return
  if (old && key !== old) {
    step.set = Object.fromEntries(
      Object.entries(step.set).map(([k, v]) => [k === old ? key : k, v])
    )
  } else if (!old) step.set[key] = key
  emit('change')
}
</script>
<template>
  <nav class="sim-line process-order" ref="strip" :aria-label="l('executionOrder')">
    <strong>{{ l('executionOrder') }}</strong>
    <template v-for="(s, i) in process.steps" :key="i">
      <span v-if="i">→</span>
      <button @click="locate(i)" :title="s.name">{{ i + 1 }} · {{ s.name }}</button>
    </template>
    <button @click="addStep">＋ {{ l('step') }}</button>
  </nav>
  <ProcessReplay
    :doc="doc"
    :process="process"
    :values="values"
    :result="result"
    editable
    @change="emit('change')"
    @locate="locate"
  />
  <div class="sim-fields">
    <label
      >{{ l('maxIterations')
      }}<input
        :value="process.maxIterations"
        type="number"
        min="1"
        max="4096"
        @change="emit('patch', { maxIterations: Number(input($event)) })"
    /></label>
    <label
      >{{ l('until')
      }}<input
        :value="process.until"
        class="mono"
        @change="emit('patch', { until: input($event) })"
      />
      <FormulaEditor
        :value="process.until"
        :title="l('until')"
        :doc="doc"
        :process="process"
        @apply="emit('patch', { until: $event })"
      />
    </label>
    <label
      >{{ l('success')
      }}<input
        :value="process.success"
        class="mono"
        @change="emit('patch', { success: input($event) })"
      />
      <FormulaEditor
        :value="process.success"
        :title="l('success')"
        :doc="doc"
        :process="process"
        @apply="emit('patch', { success: $event })"
      />
    </label>
  </div>
  <span class="sim-note">{{ l('trueHelp') }}</span>
  <div class="sim-line">
    <input
      v-model="query"
      type="search"
      class="sim-search grow"
      data-process-filter
      :placeholder="bt('filterSteps')"
      :aria-label="bt('filterSteps')"
    />
    <span class="sim-note"
      >{{ l('local') }} {{ locals.length }} / {{ process.locals.length }}　{{ l('step') }}
      {{ steps.length }} / {{ process.steps.length }}</span
    >
  </div>
  <div class="sim-line">
    <h3>{{ l('local') }}</h3>
    <button @click="local">＋ {{ l('local') }}</button>
  </div>
  <div v-if="message" class="sim-error">{{ message }}</div>
  <div v-if="locals.length" class="sim-scroll">
    <table class="sim-table">
      <thead>
        <tr>
          <th>{{ l('name') }}</th>
          <th>{{ l('id') }}</th>
          <th>{{ l('initial') }}</th>
          <th>{{ l('unit') }}</th>
          <th>{{ l('actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ q, i } in locals" :key="q.id">
          <td><input v-model.lazy="q.name" @change="emit('change')" /></td>
          <td>
            <input :value="q.id" class="mono" :title="l('idHint')" @change="localId(q, $event)" />
          </td>
          <td>
            <input v-model.lazy="q.initial" class="mono" @change="emit('change')" />
            <FormulaEditor
              :value="q.initial"
              :title="q.name"
              :doc="doc"
              :process="process"
              :local="i"
              random
              @apply="
                (v) => {
                  q.initial = v
                  emit('change')
                }
              "
            />
          </td>
          <td><input v-model.lazy="q.unit" class="sim-unit" @change="emit('change')" /></td>
          <td>
            <div class="sim-line">
              <button
                :disabled="!i"
                :title="l('up')"
                @click="
                  () => {
                    move(process.locals, i, -1)
                    emit('change')
                  }
                "
              >
                ↑
              </button>
              <button
                :disabled="i === process.locals.length - 1"
                :title="l('down')"
                @click="
                  () => {
                    move(process.locals, i, 1)
                    emit('change')
                  }
                "
              >
                ↓
              </button>
              <button :title="l('remove')" class="danger" @click="remove(i)">×</button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <div class="sim-line">
    <h3>{{ l('step') }}</h3>
    <button @click="addStep">＋ {{ l('step') }}</button>
  </div>
  <div v-for="{ s, i } in steps" :key="i" :data-process-step="i" class="sim-step sim-stack">
    <div class="sim-line">
      <strong>{{ i + 1 }}</strong>
      <input v-model.lazy="s.name" :title="l('name')" @change="emit('change')" />
      <label class="sim-inline"
        >{{ l('when')
        }}<input
          :value="s.when"
          placeholder="1"
          class="mono"
          @change="
            ($event) => {
              s.when = input($event).trim() || undefined
              emit('change')
            }
          "
        />
        <FormulaEditor
          :value="s.when"
          :title="s.name + ' · ' + l('when')"
          :doc="doc"
          :process="process"
          :step="i"
          :fallback="1"
          random
          @apply="
            (v) => {
              s.when = v
              emit('change')
            }
          "
        />
      </label>
      <button
        :disabled="!i"
        :title="l('up')"
        @click="
          () => {
            move(process.steps, i, -1)
            emit('change')
          }
        "
      >
        ↑
      </button>
      <button
        :disabled="i === process.steps.length - 1"
        :title="l('down')"
        @click="
          () => {
            move(process.steps, i, 1)
            emit('change')
          }
        "
      >
        ↓
      </button>
      <button :title="l('duplicate')" @click="changeStep(i, true)">
        {{ l('duplicate') }}
      </button>
      <button :title="l('remove')" class="danger" @click="changeStep(i, false)">×</button>
    </div>
    <div v-for="key in Object.keys(s.set)" :key="key" class="sim-line">
      <select :value="key" @change="write(s, key, $event)">
        <option
          v-for="v in process.locals"
          :key="v.id"
          :value="v.id"
          :disabled="v.id !== key && Object.hasOwn(s.set, v.id)"
        >
          {{ v.name }} · {{ v.id }}
        </option>
      </select>
      <span>←</span>
      <input
        v-model.lazy="s.set[key]"
        class="mono grow"
        :aria-label="l('expression')"
        @change="emit('change')"
      />
      <FormulaEditor
        :value="s.set[key]"
        :assignment="key"
        :title="s.name + ' · ' + (process.locals.find((v) => v.id === key)?.name ?? key)"
        :doc="doc"
        :process="process"
        :step="i"
        random
        @apply="
          (v) => {
            s.set[key] = v
            emit('change')
          }
        "
      />
      <button
        :title="l('remove')"
        class="danger"
        @click="
          () => {
            delete s.set[key]
            emit('change')
          }
        "
      >
        ×
      </button>
    </div>
    <div>
      <button :disabled="Object.keys(s.set).length >= process.locals.length" @click="write(s)">
        ＋ {{ l('assign') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.process-order {
  flex-wrap: nowrap;
  overflow-x: auto;
  padding-block: 4px;
}
.process-order > * {
  flex: none;
}
.process-order button {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sim-step:focus-within {
  border-color: var(--sim-accent);
}
</style>
