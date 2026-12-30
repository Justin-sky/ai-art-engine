<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { useEconomy, download } from './studio'
import { useSimText } from '../simulation/editor'
import {
  amounts,
  cellNumber,
  dictionary,
  importParameter,
  importAction,
  numericExtract,
  rowKey,
  searchCatalog,
  type DataCatalog,
  type CatalogTable
} from '@shared/gameAssets/economy/catalog'
import '../simulation/simulation.css'
const props = defineProps<{ data?: DataCatalog; warning: string; busy: boolean }>()
defineEmits<{ import: []; export: [] }>()
const e = useEconomy(),
  l = useSimText()
const group = ref(''),
  filter = ref(''),
  only = ref(false),
  key = ref(''),
  page = ref(0),
  query = ref(''),
  field = ref(''),
  cross = ref('')
const q = ref(''),
  pos = ref(0),
  col = ref(''),
  confirm = ref(false),
  message = ref(''),
  mode = ref<'cell' | 'action' | 'extract'>('cell')
const parameter = ref(''),
  module = ref(e.selected || e.root),
  rule = ref(''),
  cost = ref(''),
  grant = ref(''),
  at = ref(0),
  when = ref(''),
  picked = ref<string[]>([])
const size = 50
const sheet = ref<HTMLElement>()
const tables = computed(() => props.data?.tables ?? [])
const groups = computed(() => [...new Set(tables.value.map((t) => t.group))])
const names = computed(() => (props.data ? dictionary(props.data) : new Map()))
const links = computed(() => e.plan.catalog?.links ?? [])
const refCounts = computed(() => {
  const m = new Map<string, number>()
  for (const v of links.value) m.set(v.table, 1 + (m.get(v.table) ?? 0))
  return m
})
const total = computed(() => tables.value.reduce((n, t) => n + t.rows.length, 0))
const indices = computed(() => {
  const found = new Map<string, number[]>()
  if (cross.value)
    for (const t of tables.value) {
      const hits = searchCatalog(t, cross.value)
      if (hits.length) found.set(t.id, hits)
    }
  return found
})
const filtered = computed(() =>
  tables.value.filter(
    (t) =>
      (!group.value || t.group === group.value) &&
      (!only.value || refCounts.value.has(t.id)) &&
      (!cross.value || indices.value.has(t.id)) &&
      [t.title, t.id, t.group, ...t.columns]
        .join(' ')
        .toLowerCase()
        .includes(filter.value.trim().toLowerCase())
  )
)
const table = computed(() => filtered.value.find((t) => t.id === key.value) ?? filtered.value[0])
const refs = computed(() => links.value.filter((v) => v.table === table.value?.id))
const results = computed(() =>
  table.value
    ? cross.value
      ? (indices.value.get(table.value.id) ?? [])
      : searchCatalog(table.value, query.value, field.value)
    : []
)
const visible = computed(() => results.value.slice(page.value * size, (page.value + 1) * size))
const row = computed(() => table.value?.rows[pos.value])
const fields = computed(
  () =>
    table.value?.columns.map((k, i) => ({
      k,
      index: i,
      v: row.value?.[i],
      role: table.value?.roles?.[k],
      items: amounts(row.value?.[i])
    })) ?? []
)
const chosen = computed(() => fields.value.find((v) => v.k === col.value))
const lists = computed(() => fields.value.filter((x) => x.items.length))
const dictKeys = computed(() => {
  const r = new Set<string>()
  if (props.data?.resources?.table === table.value?.id) r.add(props.data!.resources!.key)
  for (const f of fields.value) if (f.role === 'resource') r.add(f.k)
  return r
})
watch(table, () => {
  field.value = ''
  query.value = ''
  picked.value = []
  message.value = ''
  mode.value = 'cell'
})
watch(
  results,
  () => {
    page.value = 0
    select(results.value[0] ?? 0)
  },
  { immediate: true }
)
watch(
  [tables, () => e.sourceFocus],
  ([ts, f]) => {
    if (!f || !ts.length) return
    const t = ts.find((v) => v.id === f.table)
    if (!t) return
    clear()
    key.value = t.id
    const idx = f.row == null ? 0 : t.rows.findIndex((_, i) => rowKey(t, i) === f.row)
    e.sourceFocus = undefined
    if (idx >= 0)
      void nextTick(() => {
        page.value = Math.floor(idx / size)
        select(idx, t.columns.includes(f.field ?? '') ? f.field : undefined)
        void nextTick(() =>
          sheet.value
            ?.querySelector('.picked')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        )
      })
  },
  { immediate: true }
)
function flip(n: number) {
  page.value += n
  select(visible.value[0] ?? 0)
}
function select(i: number, k?: string) {
  pos.value = i
  const t = table.value
  if (!t || !row.value) return
  col.value =
    k ?? fields.value.find((x) => x.items.length || x.role === 'value')?.k ?? t.columns[0]!
  const id = rowKey(t, i)
  parameter.value = t.title + ' · ' + id + ' · ' + col.value
  rule.value = t.title + ' · ' + id
  cost.value = lists.value.find((x) => x.role === 'cost')?.k ?? ''
  grant.value = lists.value.find((x) => x.role === 'grant')?.k ?? ''
  if (!e.plan.modules.some((m) => m.id === module.value)) module.value = e.root
  message.value = ''
}
function clear() {
  cross.value = ''
  q.value = ''
  query.value = ''
  field.value = ''
  group.value = ''
  filter.value = ''
  only.value = false
}
function findAll(term: string) {
  if (!term.trim()) {
    clear()
    return
  }
  clear()
  q.value = term
  cross.value = term.trim()
}
function name(t: CatalogTable, i: number, j: number) {
  const v = t.rows[i]?.[j]
  if (v === null || v === undefined) return '—'
  const mapped = dictKeys.value.has(t.columns[j]!) ? names.value.get(String(v)) : undefined
  return mapped ? v + ' · ' + mapped : String(v)
}
function make(ruleMode = false) {
  const data = props.data,
    t = table.value
  if (!data || !t || !row.value) return
  let id = ''
  if (
    e.edit((p) => {
      id = ruleMode
        ? importAction(p, data, t, {
            module: module.value,
            row: pos.value,
            name: rule.value,
            costs: cost.value || undefined,
            grants: grant.value || undefined,
            at: at.value,
            when: when.value
          })
        : importParameter(p, data, t, pos.value, col.value, parameter.value)
    })
  )
    message.value = l('made') + ' · ' + id
}
function exportNumeric() {
  if (!props.data || !table.value) return
  try {
    const doc = numericExtract(props.data, table.value, picked.value, results.value)
    download(table.value.id + '.numerical.json', JSON.stringify(doc))
    e.error = ''
  } catch (err) {
    e.error = String(err)
  }
}
function detach() {
  if (!confirm.value) {
    confirm.value = true
    return
  }
  e.edit((p) => {
    delete p.catalog
  })
  confirm.value = false
}
</script>
<template>
  <div class="sim-ui eco-scroll eco-pad econ-data sim-stack" data-economy-data>
    <div class="sim-line">
      <h3>{{ e.plan.catalog?.title ?? l('sourceLibrary') }}</h3>
      <span v-if="data" class="sim-value"
        >{{ tables.length }} {{ l('tableCount') }} · {{ total.toLocaleString() }}
        {{ l('rowCount') }}</span
      >
      <button :disabled="busy" @click="$emit('import')">↑ {{ l('catalogFile') }}</button>
      <button v-if="data" @click="$emit('export')">↓ {{ l('projectFile') }}</button>
      <button v-if="e.plan.catalog" class="danger" @click="detach">
        {{ l(confirm ? 'confirm' : 'detach') }}
      </button>
    </div>
    <div v-if="warning" class="sim-error">{{ warning }}</div>
    <div class="sim-note">
      {{
        data
          ? l(e.plan.catalog?.embedded ? 'sourceEmbedded' : 'sourceLocal')
          : e.plan.catalog
            ? l('notHere')
            : l('sourceIntro')
      }}
    </div>
    <template v-if="data">
      <div class="sim-line">
        <select v-model="group" :aria-label="l('group')">
          <option value="">{{ l('group') }} · {{ l('all') }}</option>
          <option v-for="g in groups" :key="g">{{ g }}</option>
        </select>
        <input type="search" v-model="filter" :placeholder="l('filter')" />
        <label class="edata-toggle"
          ><input type="checkbox" v-model="only" />{{ l('linkedOnly') }}</label
        >
        <span class="grow" />
        <input
          type="search"
          v-model="q"
          @keydown.enter="findAll(q)"
          :placeholder="l('rowFilter')"
        />
        <button @click="findAll(q)">{{ l('cross') }}</button>
        <button v-if="cross || filter || group || only || query || field" @click="clear">
          {{ l('clearSearch') }}
        </button>
      </div>
      <div class="edata-layout">
        <aside class="sim-scroll" data-config-tables>
          <button
            v-for="t in filtered"
            :key="t.id"
            :data-source-table="t.id"
            :class="{ active: t.id === table?.id }"
            @click="key = t.id"
          >
            <strong>{{ t.title }}</strong
            ><small
              >{{ t.id }} · {{ indices.get(t.id)?.length ?? t.rows.length }}
              {{ refCounts.has(t.id) ? ' ↗ ' + refCounts.get(t.id) : '' }}</small
            >
          </button>
        </aside>
        <section v-if="table" class="sim-stack edata-sheet">
          <div class="sim-line">
            <h3>{{ table.title }} · {{ table.id }}</h3>
            <small>{{ table.group }} · {{ results.length }} / {{ table.rows.length }}</small>
          </div>
          <p v-if="table.description || table.source" class="sim-note">
            {{ table.description }} {{ table.source }}
          </p>
          <div class="sim-line">
            <template v-if="!cross"
              ><select v-model="field" :aria-label="l('columnFilter')">
                <option value="">{{ l('all') }}</option>
                <option v-for="k in table.columns" :key="k">{{ k }}</option>
              </select>
              <input type="search" class="grow" v-model="query" :placeholder="l('rowFilter')"
            /></template>
            <span v-else class="grow">{{ cross }}</span>
            <button :disabled="!page" @click="flip(-1)">‹</button>
            {{ page + 1 }} / {{ Math.max(1, Math.ceil(results.length / size)) }}
            <button :disabled="(page + 1) * size >= results.length" @click="flip(1)">›</button>
          </div>
          <div ref="sheet" class="sim-scroll edata-rows">
            <table class="sim-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th v-for="k in table.columns" :key="k">
                    {{ k }}<small v-if="table.roles?.[k]"> · {{ l(table.roles[k]!) }}</small>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="i in visible"
                  :key="i"
                  :data-row-key="rowKey(table, i)"
                  :class="{ current: i === pos }"
                >
                  <td>{{ i + 1 }}</td>
                  <td
                    v-for="(k, j) in table.columns"
                    :key="k"
                    :class="{ picked: i === pos && k === col }"
                  >
                    <button :title="name(table, i, j)" @click="select(i, k)">
                      {{ name(table, i, j) }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <details class="sim-vars">
            <summary>{{ l('reference') }} · {{ refs.length }}</summary>
            <p>{{ l('refHelp') }}</p>
            <div v-for="(r, i) in refs" :key="i" class="sim-line">
              <code>{{ r.row ?? '*' }} · {{ r.field }}</code> → {{ l(r.kind) }} · {{ r.target }}
              {{ r.note }}
              <button
                v-if="r.kind === 'rule' && e.plan.rules.some((v) => v.id === r.target)"
                @click="e.openRules(e.plan.rules.find((v) => v.id === r.target)!.module, r.target)"
              >
                ↗ {{ l('open') }}
              </button>
            </div>
          </details>
        </section>
        <aside v-if="table && chosen && results.length" class="sim-stack edata-preview sim-scroll">
          <strong>{{ l('rowLabel') }} {{ rowKey(table, pos) }} · {{ col }}</strong>
          <code>{{ chosen.v ?? '—' }}</code>
          <div v-if="chosen.items.length" class="sim-stack">
            <strong>{{ l('breakdown') }}</strong>
            <button v-for="(v, i) in chosen.items" :key="i" @click="findAll(v.id)">
              {{ names.get(v.id) ?? v.id }} × {{ v.quantity }} · {{ v.id }} ↗
            </button>
          </div>
          <div class="sim-line">
            <button
              v-for="k in ['cell', 'action', 'extract'] as const"
              :key="k"
              :class="{ active: mode === k }"
              @click="mode = k"
            >
              {{ l(k === 'cell' ? 'parameter' : k === 'action' ? 'rule' : 'table') }}
            </button>
          </div>
          <template v-if="mode === 'cell'">
            <label
              >{{ l('field')
              }}<select
                :value="col"
                @change="select(pos, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="k in table.columns" :key="k">{{ k }}</option>
              </select></label
            >
            <label>{{ l('name') }}<input v-model="parameter" /></label>
            <button
              class="sim-primary"
              :disabled="cellNumber(chosen.v) === undefined || !parameter.trim()"
              @click="make()"
            >
              {{ l('useValue') }}
            </button>
          </template>
          <template v-else-if="mode === 'action'">
            <p class="sim-note">{{ l('actionHelp') }}</p>
            <label>{{ l('name') }}<input v-model="rule" /></label>
            <label
              >{{ l('module')
              }}<select v-model="module">
                <option v-for="v in e.plan.modules" :key="v.id" :value="v.id">
                  {{ v.name }} · {{ v.id }}
                </option>
              </select></label
            >
            <label
              >{{ l('costColumn')
              }}<select v-model="cost">
                <option value="">{{ l('unset') }}</option>
                <option v-for="v in lists" :key="v.k" :disabled="grant === v.k">{{ v.k }}</option>
              </select></label
            >
            <label
              >{{ l('grantColumn')
              }}<select v-model="grant">
                <option value="">{{ l('unset') }}</option>
                <option v-for="v in lists" :key="v.k" :disabled="cost === v.k">{{ v.k }}</option>
              </select></label
            >
            <label>{{ l('oneTime') }}<input type="number" min="0" v-model.number="at" /></label>
            <label>{{ l('when') }}<input class="mono" v-model="when" /></label>
            <button
              class="sim-primary"
              :disabled="(!cost && !grant) || !rule.trim()"
              @click="make(true)"
            >
              {{ l('useAction') }}
            </button>
          </template>
          <template v-else>
            <p class="sim-note">{{ l('exportNumericHint') }}</p>
            <label v-for="x in fields" :key="x.k" class="edata-toggle"
              ><input
                type="checkbox"
                :value="x.k"
                v-model="picked"
                :disabled="cellNumber(x.v) === undefined && !picked.includes(x.k)"
              />{{ x.k }}</label
            >
            <button :disabled="!picked.length" @click="exportNumeric">
              ↓ {{ l('exportNumeric') }}
            </button>
          </template>
          <span v-if="message" class="sim-value">{{ message }}</span>
        </aside>
        <p v-else>{{ l('none') }}</p>
      </div>
    </template>
  </div>
</template>
<style>
.econ-data .edata-toggle {
  flex-direction: row;
  align-items: center;
  overflow-wrap: anywhere;
}
.edata-layout {
  display: grid;
  grid-template-columns: minmax(185px, 18%) minmax(0, 1fr) minmax(235px, 19%);
  gap: 14px;
  flex: 1;
  min-height: 360px;
}
.edata-layout aside {
  background: var(--bg-panel);
}
.edata-layout aside:first-child button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  border-color: transparent;
  white-space: normal;
  gap: 3px;
  text-align: start;
  overflow-wrap: anywhere;
}
.edata-layout aside:first-child button.active {
  background: var(--sim-tint);
  color: var(--sim-accent);
}
.edata-layout aside:first-child small {
  color: var(--sim-dim);
}
.edata-preview {
  padding: 15px;
  overflow-wrap: anywhere;
}
.edata-preview button {
  white-space: normal;
}
.edata-preview > * {
  flex-shrink: 0;
}
.edata-sheet {
  min-height: 0;
}
.edata-sheet details {
  max-height: 32%;
  overflow: auto;
}
.edata-rows {
  flex: 1;
  min-height: 160px;
}
.edata-rows .sim-table :is(th, td) {
  padding: 3px 5px;
  white-space: nowrap;
}
.edata-rows .sim-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 9px 11px;
}
.edata-rows .sim-table tr.current td {
  background: var(--sim-tint);
}
.edata-rows .sim-table tr.current td.picked {
  box-shadow: inset 0 0 0 1px var(--sim-accent);
}
.edata-rows .sim-table button {
  max-width: 240px;
  background: transparent;
  min-height: 22px;
  padding: 4px 6px;
  border: none;
  display: block;
  width: 100%;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
}
@container eco (max-width:1040px) {
  .edata-layout {
    grid-template-columns: 180px minmax(0, 1fr);
    grid-template-rows: 460px auto;
    flex: none;
  }
  .edata-preview {
    grid-column: 1/-1;
  }
}
@container eco (max-width:640px) {
  .edata-layout {
    display: flex;
    flex-direction: column;
  }
  .edata-layout aside:first-child {
    max-height: 160px;
  }
  .edata-sheet {
    height: 420px;
    flex: none;
  }
}
</style>
