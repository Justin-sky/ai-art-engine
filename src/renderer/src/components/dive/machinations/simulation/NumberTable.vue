<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NumericTable, NumericalDocument, Quantity } from '@shared/gameAssets/simulation/types'
import { nextId, parseRows, input, rename, downloadFile, useSimText, move } from './editor'
const props = defineProps<{ doc: NumericalDocument; table: NumericTable }>()
const emit = defineEmits<{ change: [] }>()
const l = useSimText()
const page = ref(0),
  size = 80
const pages = computed(() => Math.max(1, Math.ceil(props.table.rows.length / size)))
const rows = computed(() => props.table.rows.slice(page.value * size, (page.value + 1) * size))
const pasted = ref(''),
  editing = ref(false),
  msg = ref('')
watch(
  () => props.table,
  () => {
    page.value = 0
    pasted.value = ''
    editing.value = false
    msg.value = ''
  }
)
watch(pages, (n) => {
  if (page.value >= n) page.value = n - 1
})
function addColumn() {
  const id = nextId('c', props.table.columns)
  props.table.columns.push({ id, name: l('column') + ' ' + (props.table.columns.length + 1) })
  for (const row of props.table.rows) row[id] = 0
  emit('change')
}
function removeColumn(i: number) {
  const [c] = props.table.columns.splice(i, 1)
  for (const row of props.table.rows) delete row[c!.id]
  emit('change')
}
function columnId(c: Quantity, ev: Event) {
  if (!rename(props.doc, c, input(ev).trim(), props.table)) {
    ;(ev.target as HTMLInputElement).value = c.id
    msg.value = l('idHint')
    return
  }
  msg.value = ''
  emit('change')
}
function addRow() {
  const t = props.table
  const row = Object.fromEntries(t.columns.map((c) => [c.id, 0]))
  if (t.columns.length) row[t.columns[0]!.id] = t.rows.length
  t.rows.push(row)
  page.value = pages.value - 1
  emit('change')
}
function parse(append: boolean) {
  try {
    const rows = parseRows(props.table, pasted.value)
    props.table.rows = append ? [...props.table.rows, ...rows] : rows
    editing.value = false
    msg.value = ''
    pasted.value = ''
    page.value = 0
    emit('change')
  } catch {
    msg.value = l('noRows')
  }
}
function csv() {
  const { columns, rows, id } = props.table
  downloadFile(
    id + '.csv',
    [
      columns.map((c) => c.id).join(','),
      ...rows.map((row) => columns.map((c) => row[c.id]).join(','))
    ].join('\r\n')
  )
}
</script>
<template>
  <div class="sim-line">
    <span class="sim-note">{{ table.rows.length }} × {{ table.columns.length }}</span>
    <button @click="addColumn">＋ {{ l('column') }}</button
    ><button @click="addRow">＋ {{ l('row') }}</button>
    <button @click="editing = !editing">{{ l('paste') }}</button><button @click="csv">↓ CSV</button>
    <template v-if="pages > 1">
      <button :disabled="page === 0" :title="l('previous')" @click="page--">‹</button>
      {{ page + 1 }} / {{ pages }}
      <button :disabled="page >= pages - 1" :title="l('next')" @click="page++">›</button>
    </template>
  </div>
  <div v-if="editing" class="sim-stack">
    <textarea v-model="pasted" rows="5" :placeholder="l('pasteHelp')" />
    <div class="sim-line">
      <button class="sim-primary" @click="parse(true)">{{ l('append') }}</button
      ><button @click="parse(false)">{{ l('replace') }}</button>
    </div>
  </div>
  <div v-if="msg" class="sim-error">{{ msg }}</div>
  <div class="sim-scroll">
    <table class="sim-table sim-data">
      <thead>
        <tr>
          <th>#</th>
          <th v-for="(c, i) in table.columns" :key="c.id">
            <div class="sim-line">
              <input v-model.lazy="c.name" :title="l('name')" @change="emit('change')" />
              <button
                :disabled="i === 0"
                :title="l('up')"
                @click="
                  () => {
                    move(table.columns, i, -1)
                    emit('change')
                  }
                "
              >
                ‹
              </button>
              <button
                :disabled="i === table.columns.length - 1"
                :title="l('down')"
                @click="
                  () => {
                    move(table.columns, i, 1)
                    emit('change')
                  }
                "
              >
                ›
              </button>
              <button
                :disabled="table.columns.length === 1"
                class="danger"
                :title="l('remove')"
                @click="removeColumn(i)"
              >
                ×
              </button>
            </div>
            <div class="sim-line">
              <input
                :value="c.id"
                class="mono"
                :title="l('idHint')"
                @change="columnId(c, $event)"
              /><input
                v-model.lazy="c.unit"
                class="sim-unit"
                :placeholder="l('unit')"
                @change="emit('change')"
              />
            </div>
          </th>
          <th>{{ l('actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="page * size + i">
          <td>{{ page * size + i + 1 }}</td>
          <td v-for="c in table.columns" :key="c.id">
            <input
              v-model.lazy.number="row[c.id]"
              type="number"
              step="any"
              @change="emit('change')"
            />
          </td>
          <td>
            <button
              :title="l('remove')"
              class="danger"
              @click="
                () => {
                  table.rows.splice(page * size + i, 1)
                  emit('change')
                }
              "
            >
              ×
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
