<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { extractTables } from '@shared/gameAssets/analysis/dataTables'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import type { Level, LevelSet } from '@shared/gameAssets/levels/types'
import {
  datasetLevelTable,
  guessLevelColumns,
  levelFields,
  levelFileLimit,
  mapLevelTable,
  numericLevelTable,
  parseLevelFile,
  zeroIsRoot,
  type LevelField,
  type LevelMapping,
  type LevelTable
} from '@shared/gameAssets/levels/importer'
import { levelImportText, type LevelImportText } from '@renderer/i18n/locales/levelImport'

const props = defineProps<{ project: AnalysisProject; lang: Lang }>()
const emit = defineEmits<{ apply: [set: LevelSet]; cancel: [] }>()
const t = (key: LevelImportText) => levelImportText(key, props.lang)
const fileInput = ref<HTMLInputElement>()
const selected = ref('')
const busy = ref(false),
  error = ref('')
const table = shallowRef<LevelTable>(),
  direct = shallowRef<LevelSet>()
const mapping = ref<LevelMapping>({}),
  ignoreZero = ref(false),
  more = ref(false)
const sources = computed(() => {
  const { numerical, inventory, datasets } = props.project
  const visible = new Set(numerical.tables.map((t) => t.source))
  const extra = inventory ? extractTables(inventory).filter((v) => !visible.has(v.source)) : []
  return [
    ...[...numerical.tables, ...extra].map((v, i) => ({
      label:
        t(i < numerical.tables.length ? 'table' : 'repo') +
        ' · ' +
        v.name +
        ' (' +
        v.rows.length +
        ')',
      load: () => numericLevelTable(v)
    })),
    ...(datasets ?? []).map((v) => ({
      label: t(v.layer) + ' · ' + v.name + ' (' + v.rows + ') · ' + v.source,
      load: () => datasetLevelTable(v)
    }))
  ]
})

function reset() {
  const rows = table.value
  mapping.value = rows ? guessLevelColumns(rows) : {}
  ignoreZero.value = !!rows && zeroIsRoot(rows, mapping.value)
}
function changeField(field: LevelField, event: Event) {
  mapping.value[field] = (event.target as HTMLSelectElement).value
  if (table.value && (field === 'id' || field === 'requires'))
    ignoreZero.value = zeroIsRoot(table.value, mapping.value)
}

let request = 0
async function read(load?: () => LevelTable | LevelSet | Promise<LevelTable | LevelSet>) {
  const serial = ++request
  error.value = ''
  busy.value = !!load
  direct.value = table.value = undefined
  more.value = false
  if (!load) return
  try {
    const data = await load()
    if (serial !== request) return
    if ('schema' in data) direct.value = data
    else {
      table.value = data
      reset()
    }
  } catch (e) {
    if (serial === request) error.value = String(e)
  } finally {
    if (serial === request) busy.value = false
  }
}

function chooseFile(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  selected.value = input.value = ''
  void read(async () => {
    if (file.size > levelFileLimit) throw new Error(t('limit'))
    return parseLevelFile(file.name, await file.text())
  })
}

const preview = computed<{ set?: LevelSet; error?: string }>(() => {
  if (direct.value) return { set: direct.value }
  if (!table.value) return { error: error.value }
  if (!mapping.value.id) return { error: t('needId') }
  try {
    return { set: mapLevelTable(table.value, mapping.value, ignoreZero.value) }
  } catch (e) {
    return { error: String(e) }
  }
})
const fields = computed(() =>
  levelFields.filter((key, i) => more.value || i < 9 || mapping.value[key] !== undefined)
)
const previewFields = computed(() =>
  levelFields.filter((field) =>
    preview.value.set?.levels.slice(0, 4).some((l) => l[field] !== undefined)
  )
)
function cell(level: Level, field: LevelField) {
  if (field === 'events') return level.events?.map((x) => x.id).join(' · ') ?? '—'
  if (field === 'map')
    return level.map ? level.map.rows[0]!.length + ' × ' + level.map.rows.length : '—'
  const value = level[field]
  return Array.isArray(value) ? value.join(' · ') || '—' : (value ?? '—')
}
</script>
<template>
  <section class="ga-box level-import" data-level-import>
    <div class="ga-row">
      <h3>{{ t('title') }}</h3>
      <span class="ga-fill" />
      <button @click="emit('cancel')">{{ t('cancel') }}</button>
      <button
        class="sim-primary"
        :disabled="!preview.set"
        data-level-apply
        @click="preview.set && emit('apply', preview.set)"
      >
        {{ t('apply') }}
      </button>
    </div>
    <p class="sim-note">{{ t('input') }}</p>
    <div class="ga-row">
      <select
        v-if="sources.length"
        v-model="selected"
        class="ga-fill"
        data-level-source
        :aria-label="t('source')"
        @change="read(selected === '' ? undefined : sources[Number(selected)]?.load)"
      >
        <option value="">{{ t('choose') }}</option>
        <option v-for="(source, i) in sources" :key="i" :value="String(i)">
          {{ source.label }}
        </option>
      </select>
      <button @click="fileInput?.click()">{{ t('file') }}</button>
      <input
        ref="fileInput"
        type="file"
        hidden
        accept=".csv,.tsv,.json,.txt"
        data-level-file
        @change="chooseFile"
      />
    </div>
    <p v-if="busy" class="sim-note" role="status">{{ t('loading') }}</p>
    <template v-if="table">
      <div class="ga-row">
        <strong>{{ t('mapping') }}</strong>
        <span class="sim-note">{{ table.source }}</span>
        <span class="ga-fill" />
        <button @click="reset">{{ t('reset') }}</button>
      </div>
      <div class="columns">
        <label v-for="field in fields" :key="field"
          >{{ t(field) }}{{ field === 'id' ? ' *' : '' }}
          <select
            :data-level-field="field"
            :value="mapping[field] ?? ''"
            @change="changeField(field, $event)"
          >
            <option value="">{{ t('unmapped') }}</option>
            <option v-for="c in table.columns" :key="c.id" :value="c.id">
              {{ c.id === c.name ? c.id : c.name + ' · ' + c.id }}
            </option>
          </select>
        </label>
      </div>
      <div class="ga-row">
        <button v-if="!more && fields.length < levelFields.length" @click="more = true">
          ＋ {{ t('advanced') }}
        </button>
        <label v-if="mapping.requires" class="ga-check"
          ><input v-model="ignoreZero" type="checkbox" />{{ t('zero') }}</label
        >
      </div>
      <p class="sim-note">{{ t('lists') }}</p>
    </template>
    <div v-if="preview.error" class="sim-error" role="alert">
      {{ t('error') }} · {{ preview.error }}
    </div>
    <template v-if="preview.set">
      <strong data-level-preview
        >{{ t('preview') }} · {{ preview.set.name }} · {{ preview.set.levels.length }}
        {{ t('rows') }}</strong
      >
      <div class="sample">
        <table class="sim-table">
          <thead>
            <tr>
              <th v-for="key in previewFields" :key="key">{{ t(key) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in preview.set.levels.slice(0, 4)" :key="i">
              <td v-for="key in previewFields" :key="key">
                <div>{{ cell(row, key) }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
<style scoped>
.level-import {
  overflow-wrap: anywhere;
  flex: none;
}
.level-import .columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr));
  gap: 10px;
}
.level-import .sample {
  overflow-x: auto;
}
.level-import th,
.level-import td div {
  white-space: nowrap;
}
.level-import td div {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
