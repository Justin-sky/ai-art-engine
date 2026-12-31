<script setup lang="ts">
import { computed, nextTick, ref, toRaw, watch } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { Inventory, NumericFact } from '@shared/gameAssets/analysis/repository'
import type { MappingRow } from '@shared/gameAssets/analysis/manifest'
import { mappedScale } from '@shared/gameAssets/analysis/ingest'
import { repositoryText } from '@renderer/i18n/locales/analysisRepository'
import {
  summarizeInventory,
  findFacts,
  distribution,
  type FactFilter,
  type FileFilter
} from './RepositoryIndex'

const props = defineProps<{
  inventory: Inventory
  lang: Lang
  targets: { id: string; name: string; value: number; key?: string; unit?: string }[]
  linked: Record<string, number>
}>()
const emit = defineEmits<{ bind: [index: number, target: string]; export: [] }>()
const t = (key: string) => repositoryText(key, props.lang)
const qty = (n: number) => n.toLocaleString(props.lang === 'zh' ? 'zh-CN' : 'en-US')
const repo = computed(() => toRaw(props.inventory))
const summary = computed(() => summarizeInventory(repo.value))
const statuses = computed(() => summary.value.statuses)
const links = computed(() => {
  const index = new Map<number, string[]>()
  for (const [target, row] of Object.entries(props.linked)) {
    if (!index.has(row)) index.set(row, [])
    index.get(row)!.push(target)
  }
  return index
})
const selected = ref<number>()
const target = ref('')
const targetMap = computed(() => new Map(props.targets.map((v) => [v.key ?? v.id, v])))
const dest = computed(() => targetMap.value.get(target.value))
const files = ref(false)
const filter = ref<FactFilter>('all')
const status = ref<FileFilter>('all')
const field = ref<string>()
const file = ref<number>()
const search = ref('')
const query = ref('')
const page = ref(1)
const size = 32
watch(search, (v, _, cancel) => {
  const id = setTimeout(() => {
    query.value = v.trim().toLowerCase()
  }, 135)
  cancel(() => clearTimeout(id))
})
const results = computed(() => {
  const paths = summary.value.paths
  if (!files.value)
    return findFacts(
      repo.value,
      paths,
      filter.value,
      links.value,
      query.value,
      file.value,
      field.value
    )
  const rows: number[] = []
  for (const [index, row] of repo.value.files.entries()) {
    if (
      status.value === 'unresolved'
        ? !row.unresolved
        : status.value !== 'all' && status.value !== row.status
    )
      continue
    if (query.value && !paths[index]!.includes(query.value)) continue
    rows.push(index)
  }
  return rows
})
const pages = computed(() => Math.max(1, Math.ceil(results.value.length / size)))
const rows = computed(() => results.value.slice((page.value - 1) * size, page.value * size))
const chart = computed(() =>
  !files.value && field.value != null ? distribution(repo.value, results.value) : undefined
)
const fact = computed(() => (selected.value == null ? undefined : repo.value.facts[selected.value]))
const source = (row: NumericFact) =>
  repo.value.files[row.file]!.path + (row.line ? ' · ' + row.line : '')
const scale = computed(() =>
  selected.value == null ? 1 : mappedScale(repo.value, target.value, selected.value)
)
const preview = computed(() => {
  const v = fact.value
  if (!v) return
  return Number(
    ((v.percent && dest.value?.unit === '%' ? v.value * 100 : v.value) * scale.value).toPrecision(
      14
    )
  )
})
const editor = ref<HTMLElement>()
const auditLimit = ref(24)
const auditRows = computed(() =>
  [...(repo.value.mapping?.rows ?? [])].sort(
    (a, b) => Number(a.status === 'bound') - Number(b.status === 'bound')
  )
)
const auditNotes = computed(
  () => repo.value.mapping?.issues.filter((s) => !s.match(/^(attr|input|param)\./)) ?? []
)
const selectors = computed(
  () =>
    new Map(
      (repo.value.adapter?.manifest.bindings ?? []).map((b) => [
        b.target,
        [b.file, b.path, b.field, ...(b.aliases ?? [])].filter(Boolean).join(' · ')
      ])
    )
)
const worldLinks = computed(() => {
  const m = repo.value.adapter?.manifest
  return [
    ...Object.entries(m?.worldBindings ?? {}).map(
      ([key, id]) => t('player') + ' · ' + key + ' ← ' + id
    ),
    ...Object.entries(m?.opponentBindings ?? {}).map(
      ([key, id]) => t('opponent') + ' · ' + key + ' ← ' + id
    )
  ]
})
async function inspect(row: MappingRow, index: number) {
  viewFacts()
  await nextTick()
  page.value = Math.floor(index / size) + 1
  await nextTick()
  selectRow(index)
  if (targetMap.value.has(row.target)) target.value = row.target
  await nextTick()
  editor.value?.scrollIntoView?.({ block: 'nearest' })
}
const statusList: FileFilter[] = [
  'all',
  'read',
  'unresolved',
  'excluded',
  'unsupported',
  'oversize',
  'error',
  'limit'
]
const filterList: FactFilter[] = ['all', 'mapped', 'unmapped', 'candidate', 'percent']
function reset() {
  search.value = query.value = ''
  file.value = field.value = undefined
  status.value = filter.value = 'all'
  selected.value = undefined
  page.value = 1
}
function viewFiles(key: FileFilter) {
  reset()
  files.value = true
  status.value = key
}
function viewFacts(fileIndex?: number, key?: string) {
  reset()
  files.value = false
  file.value = fileIndex
  field.value = key
}
function filterFacts(mode: FactFilter) {
  viewFacts()
  filter.value = mode
}
function selectRow(index: number) {
  selected.value = index
  target.value = ''
}
watch(repo, () => {
  viewFacts()
  target.value = ''
  auditLimit.value = 24
})
watch([filter, status, query, file, field], () => {
  page.value = 1
  selected.value = undefined
})
watch(pages, (n) => {
  page.value = Math.min(page.value, n)
})
watch(page, () => {
  selected.value = undefined
})
function move(ev: Event) {
  const input = ev.target as HTMLInputElement
  if (Number.isFinite(input.valueAsNumber))
    page.value = Math.min(pages.value, Math.max(1, Math.floor(input.valueAsNumber)))
  input.value = String(page.value)
}
function bind() {
  if (selected.value == null || (!dest.value && target.value !== 'new')) return
  emit('bind', selected.value, target.value)
  selected.value = undefined
  target.value = ''
}
</script>
<template>
  <section class="repository" data-repository-view>
    <div class="tools">
      <h2>{{ t('title') }}</h2>
      <span class="sim-note">{{ repo.root }} · {{ (repo.bytes / 1048576).toFixed(2) }} MiB</span>
      <span class="sim-flex" />
      <button data-repo-export @click="emit('export')">{{ t('export') }} ↓</button>
    </div>
    <div class="summary">
      <button @click="viewFacts()">
        <small>{{ t('facts') }}</small
        ><strong data-repo-count>{{ qty(repo.facts.length) }}</strong>
      </button>
      <button @click="viewFiles('read')">
        <small>{{ t('read') }}</small
        ><strong>{{ qty(statuses.read) }} / {{ qty(repo.files.length) }}</strong>
      </button>
      <button @click="filterFacts('mapped')">
        <small>{{ t('mapped') }}</small
        ><strong>{{ qty(links.size) }}</strong>
      </button>
      <button @click="filterFacts('candidate')">
        <small>{{ t('candidate') }}</small
        ><strong>{{ qty(summary.candidates) }}</strong>
      </button>
      <button @click="viewFiles('error')" :class="{ warn: statuses.error }">
        <small>{{ t('error') }}</small
        ><strong>{{ qty(statuses.error) }}</strong>
      </button>
      <button @click="viewFiles('unresolved')" :class="{ warn: summary.unresolved }">
        <small>{{ t('unresolved') }}</small
        ><strong>{{ qty(summary.unresolved) }}</strong>
      </button>
    </div>
    <div class="tools">
      <span class="sim-note">{{ t('skipped') }}</span>
      <button
        v-for="k in ['excluded', 'unsupported', 'oversize', 'limit'] as const"
        :key="k"
        :class="{ active: files && status === k }"
        @click="viewFiles(k)"
      >
        {{ t(k) }} · {{ qty(statuses[k]) }}
      </button>
      <span v-if="repo.omitted" class="warn">{{ t('omitted') }} · {{ qty(repo.omitted) }}</span>
    </div>
    <details
      data-repo-mapping
      v-if="repo.mapping && (repo.adapter || auditRows.length || auditNotes.length)"
      class="audit box"
      :open="!!repo.adapter && !!repo.mapping.issues.length"
    >
      <summary>
        <strong>{{ t('audit') }} · {{ qty(auditRows.length) }}</strong>
        <span v-if="repo.mapping.manifest"> · {{ repo.mapping.manifest }}</span>
        <span v-if="repo.mapping.issues.length" class="warn">
          · {{ t('reviewCount') }} {{ qty(repo.mapping.issues.length) }}</span
        >
      </summary>
      <div v-if="repo.adapter" class="tools">
        <strong>{{ repo.adapter.manifest.title }}</strong>
        <span>{{ repo.adapter.manifest.genres?.join(' / ') }}</span>
        <span>{{ t(repo.adapter.manifest.autoBind ? 'autoEnabled' : 'explicitOnly') }}</span>
      </div>
      <small v-for="path of repo.adapter?.manifest.models" :key="path"
        >{{ t('native') }} · {{ path }}</small
      >
      <small v-for="line in worldLinks" :key="line">{{ line }}</small>
      <small v-for="note in auditNotes" :key="note" class="warn">{{ note }}</small>
      <small v-if="auditRows.length">{{ t('mappingHelp') }}</small>
      <div class="table-wrap" v-if="auditRows.length">
        <table class="sim-table">
          <thead>
            <tr>
              <th>{{ t('target') }}</th>
              <th>{{ t('importState') }}</th>
              <th>{{ t('matches') }}</th>
              <th>{{ t('current') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in auditRows.slice(0, auditLimit)"
              :key="row.target"
              :data-repo-audit="row.target"
            >
              <td>
                <b>{{ targetMap.get(row.target)?.name || row.target }}</b>
                <small>{{ row.target }} · {{ t(row.source) }}</small>
                <small v-if="selectors.get(row.target)">{{ selectors.get(row.target) }}</small>
              </td>
              <td>
                <span :class="{ warn: row.status !== 'bound' }"
                  >{{ t(row.status) }} · {{ qty(row.count) }}</span
                >
                <small v-if="row.scale !== 1">{{ t('scale') }} × {{ row.scale }}</small>
                <small v-if="row.reason">{{ t(row.reason) }}</small>
              </td>
              <td>
                <button
                  v-for="index in row.examples"
                  :key="index"
                  class="evidence"
                  :class="{ current: linked[row.target] === index }"
                  :data-repo-inspect="index"
                  @click="inspect(row, index)"
                >
                  <b>{{ repo.facts[index]!.value }}</b> · {{ source(repo.facts[index]!) }}
                  <small>{{ repo.facts[index]!.path }}</small>
                </button>
                <small v-if="row.count > row.examples.length"
                  >{{ t('firstMatches') }} {{ row.examples.length }}</small
                >
              </td>
              <td>
                <b
                  >{{ targetMap.get(row.target)?.value ?? '—' }}
                  {{ targetMap.get(row.target)?.unit }}</b
                >
                <small v-if="linked[row.target] == null">{{ t('unmapped') }}</small>
                <button v-else class="field" @click="inspect(row, linked[row.target]!)">
                  {{ t('locate') }} ↗
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button v-if="auditLimit < auditRows.length" @click="auditLimit += 24">
          {{ t('more') }}
        </button>
      </div>
    </details>
    <section class="box" v-if="summary.top.length && !files">
      <div class="tools">
        <h3>{{ t('common') }}</h3>
        <small>{{ qty(summary.fields) }} {{ t('fields') }} · {{ t('sample') }}</small>
      </div>
      <div class="groups">
        <button
          v-for="g in summary.top"
          :key="g.field"
          :class="{ active: g.field === field }"
          :title="g.field"
          @click="viewFacts(undefined, field === g.field ? undefined : g.field)"
        >
          <span>{{ g.field || '—' }}</span
          ><b>{{ qty(g.count) }}</b>
          <i><em :style="{ width: (100 * g.count) / summary.top[0]!.count + '%' }" /></i>
        </button>
      </div>
      <div v-if="chart" class="tools distribution">
        <strong>{{ t('distribution') }} · {{ field }}</strong>
        <span>{{ t('min') }} {{ chart.min }}</span>
        <div class="bins">
          <i
            v-for="(n, i) in chart.bins"
            :key="i"
            :title="t('count') + ' · ' + qty(n)"
            :style="{ height: (100 * n) / chart.peak + '%' }"
          />
        </div>
        <span>{{ t('max') }} {{ chart.max }}</span>
        <span>{{ t('mean') }} {{ Number(chart.mean.toPrecision(7)) }}</span>
      </div>
    </section>
    <section class="box">
      <div class="tools">
        <button :class="{ active: !files }" @click="viewFacts()">{{ t('facts') }}</button>
        <button :class="{ active: files }" data-repo-files @click="viewFiles('all')">
          {{ t('files') }}
        </button>
        <input
          type="search"
          data-repo-search
          :aria-label="t('query')"
          :placeholder="t('query')"
          class="search"
          v-model="search"
        />
        <select v-if="files" data-repo-status v-model="status" :aria-label="t('status')">
          <option v-for="k in statusList" :value="k" :key="k">{{ t(k) }}</option>
        </select>
        <select v-else v-model="filter" data-repo-filter :aria-label="t('show')">
          <option v-for="k in filterList" :value="k" :key="k">{{ t(k) }}</option>
        </select>
        <button @click="reset">{{ t('reset') }}</button>
        <button class="active" v-if="file != null" @click="file = undefined">
          {{ repo.files[file]?.path }} ×
        </button>
        <button class="active" v-if="field != null" @click="field = undefined">
          {{ field }} ×
        </button>
      </div>
      <div class="tools">
        <strong>{{ qty(results.length) }} {{ t(files ? 'files' : 'facts') }}</strong>
        <span class="sim-flex" />
        <button :disabled="page <= 1" :aria-label="t('prev')" @click="page--">‹</button>
        <input
          type="number"
          min="1"
          data-repo-page
          :max="pages"
          :value="page"
          :aria-label="t('page')"
          @change="move"
        />
        <span>/ {{ pages }}</span>
        <button :disabled="page >= pages" :aria-label="t('next')" @click="page++">›</button>
      </div>
      <div ref="editor" class="mapping" v-if="!files && fact">
        <div class="tools">
          <strong>{{ fact.field }} · {{ fact.value }}</strong>
          <span>→</span>
          <select data-repo-target class="target" v-model="target" :aria-label="t('target')">
            <option value="">{{ t('choose') }}</option>
            <option value="new">＋ {{ t('add') }}</option>
            <option v-for="[id, row] in targetMap" :value="id" :key="id">
              {{ row.name }} · {{ id }} ({{ row.value }})
            </option>
          </select>
          <span v-if="scale !== 1">{{ t('scale') }} × {{ scale }}</span>
          <span v-if="dest"
            >{{ dest.value }} → <b data-repo-preview>{{ preview }}</b> {{ dest.unit }}</span
          >
          <button
            class="sim-primary"
            data-repo-bind
            :disabled="!dest && target !== 'new'"
            @click="bind"
          >
            {{ t('bind') }}
          </button>
          <button :aria-label="t('reset')" @click="selected = undefined">×</button>
        </div>
        <small>{{ source(fact) }} · {{ fact.path }}</small>
        <strong class="warn" v-if="fact.candidate">{{ t('caution') }}</strong>
        <small v-if="fact.percent">{{ t('review') }}</small>
      </div>
      <p v-if="!rows.length" class="sim-note">{{ t('empty') }}</p>
      <div v-else-if="files" :key="'f' + page" class="table-wrap">
        <table class="sim-table">
          <thead>
            <tr>
              <th>{{ t('path') }}</th>
              <th>{{ t('status') }}</th>
              <th>{{ t('facts') }}</th>
              <th>{{ t('unresolved') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in rows" :key="i" :data-repo-file="i">
              <td>{{ repo.files[i]!.path }}</td>
              <td>
                {{ t(repo.files[i]!.status)
                }}<small v-if="repo.files[i]!.reason">{{ repo.files[i]!.reason }}</small>
              </td>
              <td>{{ qty(repo.files[i]!.count) }}</td>
              <td>{{ qty(repo.files[i]!.unresolved) }}</td>
              <td>
                <button v-if="repo.files[i]!.count" @click="viewFacts(i)">
                  {{ t('locate') }} ↗
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else :key="'v' + page" class="table-wrap">
        <table class="sim-table">
          <thead>
            <tr>
              <th>{{ t('field') }}</th>
              <th>{{ t('value') }}</th>
              <th>{{ t('path') }}</th>
              <th>{{ t('mapped') }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in rows" :key="i" :data-repo-fact="i" :class="{ current: selected === i }">
              <td>
                <button class="field" @click="field = repo.facts[i]!.field">
                  {{ repo.facts[i]!.field || '—' }}</button
                ><small class="warn" v-if="repo.facts[i]!.candidate">{{ t('candidate') }}</small>
              </td>
              <td>
                <b>{{ repo.facts[i]!.value }}</b
                ><small v-if="repo.facts[i]!.percent"
                  >{{ Number((repo.facts[i]!.value * 100).toPrecision(14)) }}%</small
                >
              </td>
              <td>
                {{ source(repo.facts[i]!) }}<small>{{ repo.facts[i]!.path }}</small>
              </td>
              <td>{{ links.get(i)?.join(' · ') ?? '—' }}</td>
              <td>
                <button :data-repo-map="i" @click="selectRow(i)">
                  {{ t('mapping') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
<style scoped>
.repository,
.box,
.mapping {
  display: grid;
  gap: 12px;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  overflow-wrap: anywhere;
}
.tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.tools select {
  width: auto;
  max-width: 100%;
}
.tools .search,
.tools .target {
  flex: 1 1 240px;
  min-width: 0;
}
.tools input[type='number'] {
  width: 80px;
}
.summary,
.groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(142px, 100%), 1fr));
  gap: 8px;
}
.summary button,
.groups button {
  display: grid;
  text-align: start;
  gap: 4px;
  white-space: normal;
  padding: 10px 12px;
  overflow-wrap: anywhere;
}
.summary strong {
  font-size: 19px;
}
.summary button:first-child,
.mapping,
.current {
  background: var(--sim-tint);
}
.box,
.mapping {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
}
.box {
  background: var(--bg-panel);
}
.audit {
  display: block;
}
.audit summary {
  cursor: pointer;
}
.audit[open] > * + * {
  margin-top: 8px;
}
.evidence {
  display: block;
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
  max-width: 340px;
  margin-block: 4px;
}
.evidence.current {
  border-color: var(--sim-accent);
}
.groups {
  grid-template-columns: repeat(auto-fit, minmax(min(185px, 100%), 1fr));
}
.groups button {
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
}
.groups span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.groups i {
  grid-column: 1/-1;
  height: 5px;
  background: var(--border);
  border-radius: 3px;
  overflow: hidden;
}
.groups em {
  display: block;
  height: 100%;
  background: var(--sim-accent);
}
.bins {
  display: flex;
  align-items: end;
  gap: 3px;
  flex: 1 1 120px;
  height: 48px;
  border-bottom: 1px solid var(--border);
}
.bins i {
  flex: 1;
  background: var(--sim-accent);
  border-radius: 3px 3px 0 0;
}
.table-wrap {
  overflow: auto;
  max-height: 480px;
}
.table-wrap table {
  min-width: 625px;
}
.table-wrap th {
  position: sticky;
  top: 0;
  background: var(--sim-tint);
}
.repository small {
  display: block;
  color: var(--sim-dim);
  font-size: 12px;
}
.repository .warn {
  color: var(--sim-warn);
}
.field,
.tools button.active {
  white-space: normal;
  overflow-wrap: anywhere;
}
.field {
  color: var(--sim-accent);
  background: transparent;
  border: none;
  padding: 0;
  text-align: start;
}
</style>
