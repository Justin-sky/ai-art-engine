<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  normalizeGameObject,
  normalizeGameScene,
  type GameScene,
  type GameSceneObject
} from '@shared/gameRuntime'
import { inspectorMessages } from '../i18n/locales/chatGameInspector'

const props = defineProps<{
  scene: GameScene | null
  selected?: string
  editing?: boolean
  debug?: boolean
  disabled?: boolean
  dirty?: boolean
}>()
const emit = defineEmits<{
  edit: [object: GameSceneObject]
  select: [id: string]
  editing: [value: boolean]
  debug: [value: boolean]
  save: []
  prompt: [text: string]
}>()
const { t } = useI18n({ useScope: 'local', messages: inspectorMessages })
const object = computed(
  () => props.scene?.objects.find((item) => item.id === props.selected) ?? props.scene?.objects[0]
)
const axes = computed(() =>
  object.value?.z === undefined
    ? (['x', 'y', 'size', 'range'] as const)
    : (['x', 'y', 'z', 'size', 'range'] as const)
)
const file = ref<HTMLInputElement>()
const error = ref('')
let request = 0
watch(
  () => [props.scene, props.selected, props.disabled],
  () => {
    request++
    error.value = ''
  }
)
function patch(update: Partial<GameSceneObject>) {
  if (props.disabled || !object.value || !props.scene) return
  const next = normalizeGameObject({ ...object.value, ...update })
  if (!next) return
  const scene = normalizeGameScene({
    objects: props.scene.objects.map((entry) => (entry.id === next.id ? next : entry))
  })
  if (!scene) {
    error.value = t('tooLarge')
    return
  }
  error.value = ''
  emit('edit', next)
}
function numberValue(key: 'x' | 'y' | 'z' | 'size' | 'range', event: Event) {
  const input = event.target as HTMLInputElement
  if (input.validity.valid && Number.isFinite(input.valueAsNumber))
    patch({ [key]: input.valueAsNumber })
  else input.value = String(object.value?.[key] ?? 0)
}
function ask() {
  const current = object.value
  if (!current) return
  const { id, x, y, z, size, range, color } = current
  emit('prompt', t('prompt', { id, data: JSON.stringify({ x, y, z, size, range, color }) }))
}
// Never expose a local path or send an arbitrary file to the game. Decode and
// re-encode a bounded raster so that the exported game stays self-contained.
async function texture(event: Event) {
  const input = event.target as HTMLInputElement
  const source = input.files?.[0]
  input.value = ''
  if (!source || props.disabled || !object.value) return
  const token = ++request
  let bitmap: ImageBitmap | undefined
  try {
    if (!/^image\/(jpeg|png|webp)$/.test(source.type) || source.size > 4 * 1024 * 1024)
      throw Error()
    bitmap = await createImageBitmap(source)
    if (token !== request) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 384 / bitmap.width, 384 / bitmap.height)
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/webp', 0.85)
    if (!normalizeGameObject({ ...object.value, texture: url })) throw Error()
    patch({ texture: url })
  } catch {
    if (token === request) error.value = t('failed')
  } finally {
    bitmap?.close()
  }
}
</script>

<template>
  <section class="game-inspector">
    <span v-if="!scene || !object" class="hint">{{ t('unavailable') }}</span>
    <template v-else>
      <div class="tool-row">
        <select
          :aria-label="t('object')"
          :value="object.id"
          :disabled="disabled"
          @change="emit('select', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="entry in scene.objects" :key="entry.id" :value="entry.id">
            {{ entry.label }} · {{ entry.id }}
          </option>
        </select>
        <button
          type="button"
          :disabled="disabled"
          :aria-pressed="!!editing"
          @click="emit('editing', !editing)"
        >
          {{ t(editing ? 'play' : 'edit') }}
        </button>
        <label class="switch"
          ><input type="checkbox" :checked="debug" @change="emit('debug', !debug)" />{{
            t('debug')
          }}</label
        >
      </div>
      <div class="properties">
        <label v-for="axis in axes" :key="axis"
          >{{ axis.length === 1 ? axis.toUpperCase() : t(axis) }}
          <input
            type="number"
            :disabled="disabled"
            :min="axis === 'range' ? 0 : axis === 'size' ? 0.01 : -100000"
            :max="axis.length === 1 ? 100000 : 10000"
            step="any"
            :value="object[axis]"
            @change="numberValue(axis, $event)"
          />
        </label>
        <label
          >{{ t('color')
          }}<input
            type="color"
            :disabled="disabled"
            :value="object.color"
            @input="patch({ color: ($event.target as HTMLInputElement).value })"
        /></label>
      </div>
      <div class="tool-row">
        <input
          ref="file"
          type="file"
          hidden
          accept="image/jpeg,image/webp,image/png"
          @change="texture"
        />
        <button type="button" :disabled="disabled" @click="file?.click()">
          {{ t('texture') }}
        </button>
        <button
          v-if="object.texture"
          type="button"
          :disabled="disabled"
          @click="patch({ texture: undefined })"
        >
          {{ t('clear') }}
        </button>
        <button type="button" @click="ask">{{ t('ask') }}</button>
        <span v-if="dirty" class="dirty">{{ t('draft') }}</span>
        <button class="save" type="button" :disabled="disabled || !dirty" @click="emit('save')">
          {{ t('save') }}
        </button>
      </div>
      <span v-if="error" role="alert" class="dirty">{{ error }}</span>
      <span v-if="editing" class="hint">{{ t('hint') }}</span>
    </template>
  </section>
</template>

<style scoped>
.game-inspector {
  display: grid;
  gap: 9px;
  flex: none;
  min-width: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text);
  padding: 9px 10px;
}
.tool-row,
.switch {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.properties {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(66px, 1fr));
  gap: 6px;
}
.properties label {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.hint,
.properties label,
.switch {
  color: var(--text-muted);
  font-size: 11px;
}
.switch {
  cursor: pointer;
  gap: 3px;
}
button,
input,
select {
  min-width: 0;
  box-sizing: border-box;
  color: var(--text);
  font: inherit;
  padding: 4px 6px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
}
input[type='checkbox'] {
  accent-color: var(--accent);
  margin: 0;
}
.properties input {
  width: 100%;
  height: 26px;
}
select {
  flex: 1 1 100px;
  max-width: 100%;
  text-overflow: ellipsis;
}
input[type='color'],
select,
button {
  cursor: pointer;
}
button {
  background: var(--bg-panel);
}
button:hover:enabled {
  background: var(--bg-hover);
}
button[aria-pressed='true'],
button.save:enabled {
  color: var(--accent-fg);
  background: var(--accent-12);
}
button.save {
  margin-left: auto;
}
:disabled {
  opacity: 0.52;
  cursor: default;
}
.dirty {
  color: var(--warning);
  font-size: 11px;
}
</style>
