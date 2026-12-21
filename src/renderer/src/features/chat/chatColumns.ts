import { computed, reactive, ref, watch, type Ref } from 'vue'

type Side = 'projects' | 'preview'
export type ColumnSizes = Partial<Record<Side, number>>
export type ColumnBounds = { width: number; min: number; max: number }
const FULLSCREEN = { projects: 226, minProjects: 196, minChat: 352, minPreview: 272, ratio: 0.36 }
const COMPACT = { projects: 196, minProjects: 168, minChat: 240, minPreview: 200, ratio: 0.32 }

function clamp(width: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(width)))
}

// Limit what is rendered, without overwriting preferred sizes on window resize.
export function chatColumns(
  total: number,
  sizes: ColumnSizes,
  showPreview: boolean,
  fullscreen = true
) {
  const { projects, minProjects, minChat, minPreview, ratio } = fullscreen ? FULLSCREEN : COMPACT
  const room = Math.max(minProjects, total - minChat)
  const overlay = showPreview && room < minProjects + minPreview
  const left = clamp(
    sizes.projects ?? projects,
    minProjects,
    room - (showPreview && !overlay ? minPreview : 0)
  )
  const rightMax = Math.max(minPreview, (overlay ? total : room) - left)
  const right = overlay
    ? rightMax
    : showPreview
      ? clamp(sizes.preview ?? total * ratio, minPreview, rightMax)
      : 0
  return {
    projects: { width: left, min: minProjects, max: overlay ? room : room - right },
    preview: { width: right, min: minPreview, max: rightMax, overlay }
  }
}

function createLayout(mode: 'fullscreen' | 'docked') {
  const storageKey = `studio.chat.${mode}.columns.v1`
  const sizes: ColumnSizes = {}
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
    for (const key of ['projects', 'preview'] as const) {
      if (Number.isFinite(saved?.[key]) && saved[key] > 0) sizes[key] = saved[key]
    }
  } catch {
    // Storage may be disabled.
  }
  return reactive({ storageKey, sizes, previewOpen: mode === 'fullscreen' })
}

export function useChatColumns(fullscreen: Readonly<Ref<boolean>>) {
  const panelRef = ref<HTMLElement>()
  const width = ref(0)
  const full = createLayout('fullscreen')
  const docked = createLayout('docked')
  const layout = computed(() => (fullscreen.value ? full : docked))
  const previewOpen = computed({
    get: () => layout.value.previewOpen,
    set: (open: boolean) => {
      layout.value.previewOpen = open
    }
  })
  watch(
    panelRef,
    (panel, _, onCleanup) => {
      if (!panel) return
      const measure = () => {
        width.value = panel.clientWidth
      }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(panel)
      onCleanup(() => observer.disconnect())
    },
    { flush: 'post', immediate: true }
  )

  const columns = computed(() =>
    chatColumns(width.value, layout.value.sizes, previewOpen.value, fullscreen.value)
  )
  function resizeColumn(side: Side, value: number): void {
    const { min, max } = columns.value[side]
    const { sizes } = layout.value
    // After a window shrink, dragging the left handle should release space to
    // chat instead of moving the other handle back to its former position.
    const { width: preview, overlay } = columns.value.preview
    const ratio = (fullscreen.value ? FULLSCREEN : COMPACT).ratio
    if (
      side === 'projects' &&
      preview &&
      !overlay &&
      preview < Math.round(sizes.preview ?? width.value * ratio)
    ) {
      sizes.preview = preview
    }
    sizes[side] = clamp(value, min, max)
  }
  function saveColumns(): void {
    try {
      localStorage.setItem(layout.value.storageKey, JSON.stringify(layout.value.sizes))
    } catch {
      // Keep the in-memory preference.
    }
  }
  function resetColumn(side: Side): void {
    delete layout.value.sizes[side]
    saveColumns()
  }
  return { panelRef, columns, previewOpen, resizeColumn, saveColumns, resetColumn }
}
