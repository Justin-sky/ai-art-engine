<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { NumericalDocument } from '@shared/gameAssets/simulation/types'
import { useNumerical, type Group, type Tab } from './state'
import { fmt, downloadFile } from './editor'
import NumberGrid from './NumberGrid.vue'
import NumberProcess from './NumberProcess.vue'
import NumberTable from './NumberTable.vue'
import NumericResults from './NumericResults.vue'
import FormulaDependencies from './FormulaDependencies.vue'
import './simulation.css'
const props = defineProps<{
  source: string
  target?: HTMLElement | null
  canvas?: boolean
  running?: boolean
  blocked?: boolean
}>()
const emit = defineEmits<{ change: [document: NumericalDocument]; publish: []; close: [] }>()
const e = useNumerical(
  () => props.source,
  (d) => emit('change', d)
)
const { l } = e
const importFile = ref<HTMLInputElement>()
const tabs: Tab[] = ['overview', ...e.groups, 'results', 'files']
const icons: Record<Tab, string> = {
  overview: '⊞',
  inputs: '#',
  tables: '▦',
  formulas: 'ƒ',
  processes: '⇥',
  results: '▥',
  files: '{ }'
}
const single: Record<Group, string> = {
  inputs: 'input',
  tables: 'table',
  formulas: 'formula',
  processes: 'process'
}
const selected = computed(() =>
  e.page === 'tables' ? e.selectedTable : e.page === 'processes' ? e.selectedProcess : undefined
)
const sectionItems = computed(() => (e.page === 'tables' ? e.doc.tables : e.doc.processes))
const modified = computed(() => e.page === 'files' && e.raw !== JSON.stringify(e.doc, null, 2))
const disabled = computed(() => !!(e.locked || e.error || modified.value))
const main = ref<HTMLElement>()
async function locate(group: 'inputs' | 'tables' | 'formulas', index: number) {
  e.go(group, index)
  await nextTick()
  if (group === 'tables') return
  const row = main.value?.querySelector<HTMLElement>('[data-number-index="' + index + '"]')
  row?.scrollIntoView({ block: 'center', inline: 'nearest' })
  row?.querySelector('input')?.focus({ preventScroll: true })
}
function publish() {
  if (!props.running) e.commit()
  if (props.running || !disabled.value) emit('publish')
}
defineExpose({ e })
</script>
<template>
  <div class="sim-ui sim-editor" data-numeric-editor @keydown.stop @pointerdown.stop>
    <Teleport :to="target || 'body'" :disabled="!target">
      <header class="sim-ui sim-head" :class="{ docked: target }" @keydown.stop @pointerdown.stop>
        <button v-if="canvas && !target" @click="emit('close')">← {{ l('back') }}</button>
        <strong class="sim-brand"><b>∑</b> {{ l('model') }}</strong>
        <slot name="analysis" />
        <input
          v-model.lazy="e.doc.title"
          :disabled="!!e.locked"
          class="sim-title"
          :aria-label="l('name')"
          @change="e.update"
        />
        <button :disabled="!e.canUndo" :title="l('undo')" @click="e.undo">↶</button>
        <button :disabled="!e.canRedo" :title="l('redo')" @click="e.redo">↷</button>
        <div class="sim-flex"></div>
        <span v-if="!disabled" class="sim-note sim-info"
          >{{ l('runs') }} {{ e.doc.runs }} · {{ l('seed') }} {{ e.doc.seed }}</span
        >
        <button :disabled="disabled" :title="l('export')" @click="e.download">↓ JSON</button>
        <button
          class="sim-primary"
          data-number-run
          :disabled="disabled && !e.worker"
          @click="e.worker ? e.cancel() : e.run()"
        >
          {{ e.worker ? '■ ' + l('stop') : '▶ ' + l('run') }}
        </button>
        <button
          v-if="canvas"
          data-number-publish
          :disabled="!running && (blocked || disabled)"
          @click="publish"
        >
          {{ l(running ? 'stop' : 'publish') }}
        </button>
      </header>
    </Teleport>
    <div class="sim-body">
      <nav class="sim-nav">
        <button
          v-for="tab in tabs"
          :key="tab"
          :data-number-tab="tab"
          :class="{ active: e.page === tab }"
          :disabled="!!e.locked && tab !== 'files'"
          @click="e.go(tab)"
        >
          <i>{{ icons[tab] }}</i
          ><span>{{ l(tab) }}</span>
          <small v-if="e.groups.includes(tab as Group)">{{ e.doc[tab as Group].length }}</small>
        </button>
      </nav>
      <main :key="e.page" ref="main" class="sim-main">
        <div class="sim-content sim-stack">
          <div class="sim-line">
            <h2>{{ l(e.page) }}</h2>
            <button
              v-if="e.section"
              class="sim-primary"
              :data-add-number="e.section"
              :disabled="e.full(e.section)"
              @click="e.add(e.section)"
            >
              ＋ {{ l('create') }} {{ l(single[e.section]) }}
            </button>
            <template v-if="e.page === 'files'">
              <button @click="e.replaceDocument(e.blank())">{{ l('newModel') }}</button>
              <button @click="importFile?.click()">↑ {{ l('import') }}</button>
              <button :disabled="disabled" @click="e.saveCopy">{{ l('save') }}</button>
              <input
                ref="importFile"
                hidden
                type="file"
                accept=".json,application/json"
                @change="e.fromFile"
              />
            </template>
          </div>
          <div v-if="e.locked" class="sim-error">{{ l('unsupported') }} {{ e.locked }}</div>
          <div v-else-if="e.error" class="sim-error sim-line">
            <span class="grow">{{ l('invalid') }} {{ e.error }}</span
            ><button @click="e.reset">{{ l('reset') }}</button>
          </div>
          <div v-if="e.warning" class="sim-error sim-line">
            <span class="grow">{{ e.warning }}</span
            ><button @click="e.warning = ''">×</button>
          </div>
          <template v-if="e.page === 'overview'">
            <p class="sim-note">{{ l('summary') }}</p>
            <div class="sim-cards">
              <div v-for="g in e.groups" :key="g" class="sim-card sim-stack">
                <button class="sim-jump" @click="e.go(g)">
                  <i>{{ icons[g] }}</i
                  ><strong>{{ l(g) }}</strong
                  ><b>{{ e.doc[g].length }}</b>
                </button>
                <div v-for="(q, i) in e.doc[g].slice(0, 3)" :key="q.id" class="sim-row">
                  <button @click="e.go(g, i)">{{ q.name }}</button>
                  <code v-if="g === 'inputs' || g === 'formulas'"
                    >{{ fmt(e.values[q.id]) }} {{ 'unit' in q ? q.unit : '' }}</code
                  >
                  <code v-else>{{ q.id }}</code>
                </div>
                <div class="sim-flex"></div>
                <button
                  class="sim-add"
                  :data-add-number="g"
                  :disabled="e.full(g)"
                  @click="e.add(g)"
                >
                  ＋ {{ l('create') }} {{ l(single[g]) }}
                </button>
              </div>
            </div>
            <section class="sim-card sim-stack">
              <div class="sim-fields">
                <label
                  >{{ l('id') }}<input class="mono" :value="e.doc.id" @change="e.rootId"
                /></label>
                <label
                  >{{ l('revision') }}<input v-model.lazy="e.doc.revision" @change="e.update"
                /></label>
                <label
                  >{{ l('runs')
                  }}<input
                    v-model.lazy.number="e.doc.runs"
                    type="number"
                    min="1"
                    max="10000"
                    @change="e.update"
                /></label>
                <label
                  >{{ l('seed')
                  }}<input v-model.lazy.number="e.doc.seed" type="number" @change="e.update"
                /></label>
              </div>
              <label
                >{{ l('notes') }}<textarea v-model.lazy="e.doc.notes" rows="3" @change="e.update" />
              </label>
            </section>
            <div class="sim-note sim-tip">{{ l('linkHelp') }}</div>
          </template>
          <template v-else-if="e.section">
            <p class="sim-note">{{ l(single[e.section] + 'Help') }}</p>
            <FormulaDependencies
              v-if="e.page === 'formulas'"
              :doc="e.doc"
              :values="e.values"
              editable
              @locate="locate"
              @change="e.commit()"
            />
            <details v-if="e.page === 'processes' || e.page === 'formulas'" class="sim-vars">
              <summary>{{ l('vars') }} · {{ e.doc.inputs.length + e.doc.formulas.length }}</summary>
              <div class="sim-line">
                <code v-for="q in [...e.doc.inputs, ...e.doc.formulas]" :key="q.id" :title="q.name"
                  >{{ q.id }} = {{ fmt(e.values[q.id]) }}</code
                >
              </div>
            </details>
            <div v-if="!e.doc[e.section].length" class="sim-empty">
              <span>{{ l('none') }}</span>
              <button @click="e.add(e.section)">
                ＋ {{ l('create') }} {{ l(single[e.section]) }}
              </button>
            </div>
            <NumberGrid
              v-else-if="e.page === 'inputs' || e.page === 'formulas'"
              :e="e"
              :group="e.page"
            />
            <template v-else-if="selected">
              <div class="sim-line">
                <select v-model.number="e.selection" class="sim-select">
                  <option v-for="(q, i) in sectionItems" :key="i" :value="i">
                    {{ q.name }} · {{ q.id }}
                  </option>
                </select>
                <button :disabled="e.full(e.section)" @click="e.duplicate(e.section, e.selection)">
                  {{ l('duplicate') }}
                </button>
                <button class="danger" @click="e.remove(e.section, e.selection)">
                  {{ l('remove') }}
                </button>
              </div>
              <section class="sim-card sim-stack">
                <div class="sim-fields">
                  <label
                    >{{ l('name') }}<input v-model.lazy="selected.name" @change="e.update"
                  /></label>
                  <label
                    >{{ l('id')
                    }}<input
                      :value="selected.id"
                      class="mono"
                      :title="l('idHint')"
                      @change="e.id(selected, $event)"
                  /></label>
                  <label
                    >{{ l('source') }}<input v-model.lazy="selected.source" @change="e.update"
                  /></label>
                </div>
                <NumberTable
                  v-if="e.page === 'tables' && e.selectedTable"
                  :key="e.selection"
                  :doc="e.doc"
                  :table="e.selectedTable"
                  @change="e.update"
                />
                <NumberProcess
                  v-if="e.page === 'processes' && e.selectedProcess"
                  :key="e.selection"
                  :doc="e.doc"
                  :process="e.selectedProcess"
                  :values="e.values"
                  :result="e.result?.results[e.selection]?.sample"
                  @patch="
                    (fields) => {
                      if (e.selectedProcess) Object.assign(e.selectedProcess, fields)
                      e.update()
                    }
                  "
                  @change="e.update"
                />
              </section>
            </template>
          </template>
          <NumericResults v-else-if="e.page === 'results'" :e="e" />
          <template v-else-if="e.page === 'files'">
            <p class="sim-note">{{ l('fileHelp') }}</p>
            <section v-if="e.library.length" class="sim-card sim-stack">
              <h3>{{ l('library') }}</h3>
              <div v-for="(d, i) in e.library" :key="i" class="sim-line">
                <strong class="grow">{{ d.title }} · {{ d.revision }}</strong>
                <template v-if="e.deleting === i">
                  <span>{{ l('deleteDoc') }}</span>
                  <button @click="e.deleting = -1">{{ l('cancel') }}</button>
                  <button class="danger" @click="e.store(e.library.filter((_, j) => i !== j))">
                    {{ l('remove') }}
                  </button>
                </template>
                <template v-else>
                  <button @click="e.replaceDocument(d)">{{ l('load') }}</button>
                  <button
                    @click="downloadFile(d.id + '.numerical.json', JSON.stringify(d, null, 2))"
                  >
                    ↓ JSON
                  </button>
                  <button class="danger" @click="e.deleting = i">{{ l('remove') }}</button>
                </template>
              </div>
            </section>
            <div class="sim-line">
              <h3>{{ l('raw') }}</h3>
              <span v-if="modified">{{ l('modified') }}</span>
              <button v-if="modified" @click="e.go('files')">{{ l('reset') }}</button>
              <button
                :disabled="!modified && !e.locked"
                class="sim-primary"
                @click="e.openJson(e.raw)"
              >
                {{ l('apply') }}
              </button>
            </div>
            <textarea
              class="sim-code mono"
              v-model="e.raw"
              :aria-label="l('raw')"
              spellcheck="false"
            />
          </template>
        </div>
      </main>
    </div>
  </div>
</template>
