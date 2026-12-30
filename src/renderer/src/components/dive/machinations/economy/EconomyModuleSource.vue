<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { dictionary, rowKey, type DataCatalog } from '@shared/gameAssets/economy/catalog'
import type { Reference } from '@shared/gameAssets/economy/model'
import { useSimText } from '../simulation/editor'
import { useEconomy } from './studio'
import { displayCell, linkedRows, sourceRules, type ModuleSource } from './moduleSources'

const props = defineProps<{ data?: DataCatalog; source?: ModuleSource; entries: Reference[] }>()
const e = useEconomy()
const { l } = e
const sim = useSimText()
const table = computed(() => props.data?.tables.find((t) => t.id === props.source?.id))
const names = computed(() => (props.data ? dictionary(props.data) : new Map<string, string>()))
const page = ref(0)
const query = ref('')
const scroll = ref<HTMLElement>()
const size = 25
const expanded = ref<number>()
const related = computed(() => {
  const links = sourceRules(e.plan.catalog?.links ?? [], props.source ? [props.source] : [])
  const rules = new Map(e.plan.rules.map((r) => [r.id, r]))
  const mapped = new Map<string, { id: string; module: string; name: string }[]>()
  for (const [key, ids] of links.rows) {
    const matches = [...ids].flatMap((id) => rules.get(id) ?? [])
    if (matches.length) mapped.set(key, matches)
  }
  return mapped
})
const rulesFor = (i: number) =>
  table.value ? (related.value.get(rowKey(table.value, i)) ?? []) : []
const columns = computed(
  () =>
    table.value?.columns.map((key, j) => {
      const role = table.value?.roles?.[key]
      const label =
        role === 'key' && /^id$/i.test(key)
          ? l('recordId')
          : role === 'name' && /^name$/i.test(key)
            ? sim('name')
            : key
      return { key, j, role, label }
    }) ?? []
)
const rows = computed(() => (table.value ? linkedRows(table.value, props.source?.keys) : []))
const fallback = computed(() => !table.value || !rows.value.length)
const total = computed(() => (fallback.value ? props.entries.length : rows.value.length))
const results = computed(() => {
  const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const t = table.value
  if (!t || fallback.value)
    return props.entries.flatMap((r, i) => {
      const s = [r.id, r.name, r.source].join(' ').toLowerCase()
      return terms.every((term) => s.includes(term)) ? [i] : []
    })
  if (!terms.length) return rows.value
  const translated = columns.value.filter(
    (c) => c.role === 'resource' || c.role === 'cost' || c.role === 'grant'
  )
  return rows.value.filter((i) => {
    const s = [t.rows[i]!.join(' '), ...translated.map((c) => displayCell(t, i, c.j, names.value))]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => s.includes(term))
  })
})
const pages = computed(() => Math.max(1, Math.ceil(results.value.length / size)))
const visible = computed(() => results.value.slice(page.value * size, (page.value + 1) * size))
watch(results, () => {
  page.value = 0
})
watch([results, page], () => {
  expanded.value = undefined
  if (scroll.value) scroll.value.scrollTop = 0
})
function open(i: number, field?: string) {
  const t = table.value
  if (t) e.openTable(t.id, rowKey(t, i), field)
}
</script>
<template>
  <section class="eco-stack eco-module-source" :data-source-sheet="source?.id ?? 'entries'">
    <header class="eco-flex eco-wrap">
      <strong v-if="!table || !e.activeModule.name.startsWith(table.title)">{{
        table?.title ?? (source ? source.id : l('index'))
      }}</strong>
      <small class="eco-muted" aria-live="polite"
        >{{ results.length }} / {{ total }} {{ sim('rowCount') }}</small
      >
      <span class="eco-fill" />
      <input
        v-if="total"
        v-model="query"
        type="search"
        :placeholder="sim('rowFilter')"
        :aria-label="sim('rowFilter')"
      />
      <div v-if="pages > 1" class="eco-flex">
        <button
          type="button"
          :aria-label="l('prevRows')"
          :disabled="!page"
          data-prev-rows
          @click="page--"
        >
          ‹
        </button>
        <span>{{ page + 1 }} / {{ pages }}</span>
        <button
          type="button"
          :aria-label="l('nextRows')"
          :disabled="page + 1 >= pages"
          data-next-rows
          @click="page++"
        >
          ›
        </button>
      </div>
      <button
        v-if="source"
        type="button"
        data-open-table
        @click="e.openTable(source.id, table && rows.length ? rowKey(table, rows[0]!) : undefined)"
      >
        {{ table ? l('openSheet') : sim('sourceLibrary') }} ↗
      </button>
    </header>
    <p v-if="source && !table" class="eco-muted">{{ sim('notHere') }}</p>
    <p v-else-if="table && !rows.length" class="eco-muted">{{ l('missingRows') }}</p>
    <div v-if="visible.length" ref="scroll" class="eco-module-grid eco-scroll">
      <table v-if="table && !fallback">
        <thead>
          <tr>
            <th v-if="related.size" scope="col">{{ l('linkedRules') }}</th>
            <th
              v-for="c in columns"
              :key="c.key"
              scope="col"
              :data-source-field="c.key"
              :title="c.key"
            >
              {{ c.label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <template v-for="i in visible" :key="i">
            <tr :data-source-row="rowKey(table, i)" :class="{ chosen: expanded === i }">
              <td v-if="related.size" class="eco-row-count">
                <button
                  type="button"
                  class="eco-inline"
                  data-rule-count
                  v-if="rulesFor(i).length"
                  :aria-expanded="expanded === i"
                  :aria-label="
                    l('showRowRules', { row: rowKey(table, i), count: rulesFor(i).length })
                  "
                  @click="expanded = expanded === i ? undefined : i"
                >
                  {{ expanded === i ? '▾' : '▸' }} {{ rulesFor(i).length }}
                </button>
                <span v-else class="eco-muted">—</span>
              </td>
              <td v-for="c in columns" :key="c.key" :data-field="c.key">
                <button
                  type="button"
                  class="eco-source-cell"
                  :class="{ 'eco-cost': c.role === 'cost', 'eco-gain': c.role === 'grant' }"
                  :title="c.key + ' · ' + (table.rows[i]?.[c.j] ?? '—')"
                  @click="open(i, c.key)"
                >
                  {{ displayCell(table, i, c.j, names) }}
                </button>
              </td>
            </tr>
            <tr v-if="expanded === i && related.size" class="eco-row-detail">
              <td :colspan="columns.length + 1">
                <div class="eco-flex eco-wrap">
                  <button
                    v-for="rule in rulesFor(i)"
                    :key="rule.id"
                    type="button"
                    :data-source-rule="rule.id"
                    @click="e.openRules(rule.module, rule.id)"
                  >
                    {{ e.moduleName(rule.module) }} · {{ rule.name }} ↗
                  </button>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
      <table v-else>
        <thead>
          <tr>
            <th>{{ sim('name') }}</th>
            <th>{{ l('source') }}</th>
            <th>{{ l('index') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in visible" :key="i" :data-reference-row="entries[i]!.id">
            <td>{{ entries[i]!.name }}</td>
            <td>{{ entries[i]!.source }}</td>
            <td class="eco-muted">{{ l('coverage_' + entries[i]!.coverage) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="total" class="eco-muted">{{ l('noRowHits') }}</p>
  </section>
</template>
<style scoped>
.eco-module-source header input {
  flex: 1 1 160px;
  max-width: 300px;
  min-width: 0;
}
.eco-module-grid {
  max-height: 62vh;
  min-width: 0;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-panel);
}
.eco-module-grid table {
  width: max-content;
  min-width: 100%;
}
.eco-module-grid :is(th, td) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.eco-module-grid td:has(.eco-source-cell) {
  padding: 0;
}
.eco-module-grid button.eco-source-cell {
  display: block;
  width: 100%;
  max-width: 34rem;
  min-height: 32px;
  padding: 6px 12px;
  border: none;
  background: transparent;
  text-align: left;
  font: inherit;
  white-space: normal;
  overflow-wrap: anywhere;
  border-radius: 0;
}
.eco-module-grid button.eco-source-cell.eco-gain {
  color: var(--eco-color);
}
.eco-module-grid button.eco-source-cell.eco-cost {
  color: var(--eco-negative);
}
.eco-module-grid button.eco-source-cell:hover {
  background: var(--eco-tint);
}
.eco-module-grid td.eco-row-count {
  padding-block: 0;
}
.eco-module-grid .eco-row-count .eco-inline {
  color: var(--eco-blue);
}
.eco-module-grid .eco-row-detail td {
  background: var(--eco-tint);
}
.eco-module-grid .eco-row-detail .eco-flex {
  max-width: 90cqi;
  position: sticky;
  left: 10px;
}
.eco-module-grid .eco-row-detail button {
  white-space: normal;
  text-align: left;
}
</style>
