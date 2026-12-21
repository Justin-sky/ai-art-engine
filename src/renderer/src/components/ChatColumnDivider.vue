<script setup lang="ts">
import { ref } from 'vue'
import type { ColumnBounds } from '../features/chat/chatColumns'

const props = defineProps<{ column: ColumnBounds; label: string; right?: boolean }>()
const emit = defineEmits<{ resize: [width: number]; commit: []; reset: [] }>()
const drag = ref<{ id: number; x: number; width: number }>()

function start(event: PointerEvent): void {
  if (event.button !== 0 || drag.value) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, x: event.clientX, width: props.column.width }
}
function move(event: PointerEvent): void {
  const from = drag.value
  if (!from || from.id !== event.pointerId) return
  emit('resize', from.width + (event.clientX - from.x) * (props.right ? -1 : 1))
}
function finish(event: PointerEvent): void {
  if (drag.value?.id !== event.pointerId) return
  drag.value = undefined
  emit('commit')
}
function onKey(event: KeyboardEvent): void {
  const step = (props.right ? -1 : 1) * (event.shiftKey ? 40 : 10)
  const widths: Record<string, number> = {
    ArrowRight: props.column.width + step,
    ArrowLeft: props.column.width - step,
    Home: props.column.min,
    End: props.column.max
  }
  if (!Object.hasOwn(widths, event.key)) return
  event.preventDefault()
  emit('resize', widths[event.key])
  emit('commit')
}
</script>

<template>
  <div
    class="chat-column-divider"
    :class="{ dragging: drag }"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :title="label"
    :aria-valuemin="column.min"
    :aria-valuemax="column.max"
    :aria-valuenow="column.width"
    @pointerdown.prevent="start"
    @pointermove="move"
    @lostpointercapture="finish"
    @keydown="onKey"
    @dblclick="emit('reset')"
  />
</template>

<style scoped>
.chat-column-divider {
  position: relative;
  flex: 0 0 9px;
  margin-inline: -4.5px;
  z-index: 6;
  touch-action: none;
  cursor: col-resize;
  user-select: none;
}
.chat-column-divider::before {
  content: '';
  position: absolute;
  inset: 0 4px;
  background: var(--border);
}
.chat-column-divider:is(:hover, :focus-visible, .dragging)::before {
  inset-inline: 3px;
  background: var(--accent);
}
</style>
