<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import {
  asValue,
  unpackTable,
  type DataBlock,
  type TableData
} from '@shared/gameAssets/analysis/datasets'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { Target } from '@shared/gameAssets/analysis/project'
import { analysisText, type AnalysisText } from '@renderer/i18n/locales/analysisStudio'
import { downloadFile, fmt } from '../simulation/editor'
const props = defineProps<{ tables: DataBlock[]; lang: Lang; targets: Target[] }>()
const emit = defineEmits<{ map: [target: string, field: string, value: number, source: string] }>()
const t = (key: AnalysisText) => analysisText(key, props.lang)
const layer = ref<'config' | 'design'>('config')
const query = ref(''),
  field = ref(''),
  line = ref(''),
  page = ref(1),
  target = ref('new')
const table = shallowRef<DataBlock>()
const data = shallowRef<TableData>()
const error = ref('')
const blocks = computed(() => props.tables.filter((x) => x.layer === layer.value))
const matches = computed(() =>
  blocks.value.filter((x) =>
    (x.name + ' ' + x.source).toLowerCase().includes(query.value.trim().toLowerCase())
  )
)
const total = computed(() => blocks.value.reduce((s, x) => s + x.total, 0))
const files = computed(() => new Set(blocks.value.map((v) => v.source)).size)
watch(
  matches,
  (v) => {
    if (!v.includes(table.value!)) table.value = v.find((x) => x.name === 'fighter_def') ?? v[0]
  },
  { immediate: true }
)
watch(
  table,
  async (v, _, cancel) => {
    let stale = false
    cancel(() => {
      stale = true
    })
    data.value = undefined
    field.value = ''
    line.value = ''
    error.value = ''
    page.value = 1
    if (v)
      try {
        const d = await unpackTable(v)
        if (!stale) data.value = d
      } catch (e) {
        if (!stale) error.value = String(e)
      }
  },
  { immediate: true }
)
watch([field, line], () => {
  page.value = 1
})
const perPage = 36
const selected = computed(() => {
  const d = data.value
  const name = field.value.toLowerCase().trim(),
    row = line.value.toLowerCase().trim()
  const cols = d?.fields.map((s) => s.toLowerCase().includes(name)) ?? []
  const indices: number[] = []
  const values: number[] = []
  let min = Infinity,
    max = -Infinity,
    sum = 0
  if (d)
    for (let i = 0; i < d.rows.length; i++) {
      const [label, at, pairs] = d.rows[i]!
      if (row && !label.toLowerCase().includes(row) && !String(at).includes(row)) continue
      for (let j = 0; j < pairs.length; j += 2) {
        const col = pairs[j] as number
        if (!cols[col]) continue
        const n = asValue(pairs[j + 1]!)
        indices.push(i, j)
        values.push(n)
        min = Math.min(min, n)
        max = Math.max(max, n)
        sum += n
      }
    }
  const n = values.length
  const lineData: string[] = []
  if (name && n > 1) {
    const count = Math.min(n, 500)
    for (let i = 0; i < count; i++) {
      const v = values[Math.round((i * (n - 1)) / (count - 1))]!
      lineData.push(3 + (594 * i) / (count - 1) + ',' + (78 - (72 * (v - min)) / (max - min || 1)))
    }
  }
  return { indices, n, min, max, mean: sum / (n || 1), curve: lineData.join(' ') }
})
const pages = computed(() => Math.max(1, Math.ceil(selected.value.n / perPage)))
const visible = computed(() => {
  const rows: { id: number; label: string; at: number; field: string; value: number | string }[] =
    []
  const d = data.value
  if (d)
    for (
      let i = (page.value - 1) * perPage;
      i < Math.min(selected.value.n, page.value * perPage);
      i++
    ) {
      const [label, at, pairs] = d.rows[selected.value.indices[2 * i]!]!
      const j = selected.value.indices[2 * i + 1]!
      const k = d.fields[pairs[j] as number]!
      const value = pairs[j + 1]!
      rows.push({ id: i, label, at, field: k, value })
    }
  return rows
})
function map(row: (typeof visible.value)[number]) {
  const d = table.value!
  const v = asValue(row.value)
  const pct =
    props.targets.find((t) => t.key === target.value)?.unit === '%' &&
    String(row.value).endsWith('%')
  emit(
    'map',
    target.value,
    row.field,
    pct ? v * 100 : v,
    d.source + ' · ' + d.name + ' [' + row.at + '] ' + row.field
  )
}
function save() {
  if (data.value && table.value)
    downloadFile(
      table.value.name.replace(/[^\w.-]+/g, '_') + '.table.json',
      JSON.stringify({
        source: table.value.source,
        sheet: table.value.name,
        sha256: table.value.sha,
        rows: data.value.rows.map(([id, index, pairs]) => {
          const values: { field: string; value: number | string }[] = []
          for (let j = 0; j < pairs.length; j += 2)
            values.push({ field: data.value!.fields[pairs[j] as number], value: pairs[j + 1] })
          return { id, index, values }
        })
      })
    )
}
</script>
<template>
  <section class="datasets" data-analysis-tables>
    <aside>
      <div class="ga-row">
        <button
          v-for="k in ['config', 'design'] as const"
          :key="k"
          :class="{ active: k === layer }"
          :data-layer="k"
          @click="layer = k"
        >
          {{ t(k) }}
        </button>
      </div>
      <strong
        >{{ files }} {{ t('files') }} · {{ total.toLocaleString() }} {{ t('cellCount') }}</strong
      >
      <input v-model="query" data-table-filter :placeholder="t('search')" />
      <div class="directory">
        <button
          v-for="x in matches"
          :key="x.source + x.name"
          :class="{ active: x === table }"
          :title="x.source"
          @click="table = x"
        >
          <span>{{ x.warning ? '⚠ ' : '' }}{{ x.name }}</span
          ><small>{{ x.total.toLocaleString() }}</small>
        </button>
      </div>
    </aside>
    <main v-if="table">
      <div class="ga-row">
        <h2 data-selected-table>{{ table.name }}</h2>
        <span class="ga-fill" /><button :disabled="!data" @click="save">↓ JSON</button>
      </div>
      <small :title="table.sha">{{ table.source }} · SHA-256 {{ table.sha.slice(0, 12) }}</small>
      <p>{{ t('distinct') }} {{ t('sourceIndex') }}</p>
      <p v-if="error || table.warning" class="warning">{{ error || table.warning }}</p>
      <small v-if="table.formulas"
        >{{ t('cached') }} · {{ table.cached ?? 0 }} / {{ table.formulas }}</small
      >
      <small v-if="table.exact" class="warning">{{ t('exact') }} · {{ table.exact }}</small>
      <details v-if="table.normalized?.length">
        <summary>{{ t('normalized') }} · {{ table.normalized.length }}</summary>
        <p v-for="c in table.normalized" :key="c.cell">
          {{ c.cell }} · {{ c.original }} → {{ c.normalized }}
        </p>
      </details>
      <div class="stats">
        <div
          v-for="k in ['rows', 'columns', 'total', 'strings', 'formulas', 'skipped'] as const"
          :key="k"
        >
          <small>{{
            t(
              k === 'total'
                ? 'cellCount'
                : k === 'strings'
                  ? 'numericStrings'
                  : k === 'formulas'
                    ? 'spreadsheetFormulas'
                    : k === 'skipped'
                      ? 'unresolved'
                      : k
            )
          }}</small>
          <b>{{ table[k].toLocaleString() }}</b>
        </div>
      </div>
      <div class="ga-fields">
        <input v-model="field" data-field-filter :placeholder="t('field')" /><input
          v-model="line"
          :placeholder="t('row')"
        />
        <select v-model="target" :aria-label="t('map')">
          <option value="new">{{ t('add') }}</option>
          <option v-for="v in targets" :key="v.key" :value="v.key">
            {{ v.name }} · {{ v.key }}
          </option>
        </select>
      </div>
      <p v-if="!data && !error">{{ t('loading') }}</p>
      <div v-if="selected.curve" class="curve">
        <div>
          <b>{{ t('summary') }} · {{ t('curve') }}</b>
          <p>
            {{ fmt(selected.min) }} – {{ fmt(selected.max) }} · {{ t('mean') }}
            {{ fmt(selected.mean) }}
          </p>
        </div>
        <svg viewBox="0 0 600 84">
          <polyline :points="selected.curve" fill="none" stroke="currentColor" stroke-width="2" />
        </svg>
      </div>
      <div class="ga-row">
        <strong>{{ selected.n.toLocaleString() }} {{ t('cellCount') }}</strong
        ><span class="ga-fill" />
        <button :disabled="page === 1" @click="page--">{{ t('previous') }}</button>
        <input
          type="number"
          class="page"
          :value="page"
          min="1"
          :max="pages"
          @change="
            page = Math.max(
              1,
              Math.min(pages, Math.trunc(($event.target as HTMLInputElement).valueAsNumber) || 1)
            )
          "
        />
        / {{ pages }}
        <button :disabled="page === pages" @click="page++">{{ t('next') }}</button>
      </div>
      <div class="records">
        <div class="entry head">
          <span>{{ t('location') }}</span
          ><span>ID</span><span>{{ t('columns') }}</span
          ><span>{{ t('original') }}</span>
        </div>
        <div v-for="r in visible" :key="r.id" class="entry" data-table-cell>
          <small>{{ r.at }}</small
          ><span>{{ r.label }}</span
          ><code @click="field = r.field">{{ r.field }}</code
          ><b>{{ r.value }}</b>
          <button :disabled="Math.abs(asValue(r.value)) > Number.MAX_SAFE_INTEGER" @click="map(r)">
            {{ t('map') }} →
          </button>
        </div>
      </div>
    </main>
  </section>
</template>
<style scoped>
.datasets {
  display: grid;
  grid-template-columns: minmax(235px, 25%) minmax(0, 1fr);
  gap: 16px;
  padding: 16px;
  height: 100%;
  min-height: 550px;
}
.datasets aside,
.datasets main {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  min-width: 0;
}
.datasets .directory,
.datasets .records {
  overflow: auto;
  min-height: 0;
  flex: 1;
}
.datasets button {
  font-size: 12px;
}
.directory button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  gap: 6px;
  background: none;
  border-color: transparent;
}
.directory button span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.datasets p,
.datasets small {
  color: var(--sim-dim);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.datasets .stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
  gap: 8px;
}
.datasets .stats div,
.curve {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 9px 12px;
}
.datasets .stats b {
  font-size: 18px;
  display: block;
  color: var(--sim-accent);
}
.datasets .curve {
  display: flex;
  align-items: center;
  gap: 12px;
}
.datasets .curve svg {
  color: var(--sim-accent);
  height: 70px;
  min-width: 0;
  flex: 1;
}
.datasets .page {
  width: 78px;
}
.datasets .entry {
  display: grid;
  grid-template-columns: 9% 14% minmax(150px, 1fr) 19% 80px;
  gap: 6px;
  align-items: center;
  padding: 6px;
  min-width: 535px;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--border);
}
.datasets .entry code {
  cursor: pointer;
  color: var(--sim-accent);
}
.datasets .head {
  background: var(--sim-tint);
  position: sticky;
  top: 0;
}
@container gameanalysis (max-width:810px) {
  .datasets {
    display: flex;
    height: auto;
    flex-direction: column;
  }
  .directory {
    max-height: 175px;
    flex-basis: 175px !important;
  }
  .datasets .records {
    max-height: 470px;
    flex-basis: 470px;
  }
}
</style>
