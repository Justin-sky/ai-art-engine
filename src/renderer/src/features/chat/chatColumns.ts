import { computed, reactive, ref, watch, type Ref } from 'vue'

type Side = 'projects' | 'preview'
export type ColumnSizes = Partial<Record<Side, number>>
export type ColumnBounds = { width: number; min: number; max: number }
const FULLSCREEN = {
  projects: 226,
  minProjects: 196,
  minChat: 352,
  minPreview: 196,
  maxDefaultPreview: 300,
  ratio: 0.21
}
const COMPACT = {
  projects: 196,
  minProjects: 168,
  minChat: 240,
  minPreview: 168,
  maxDefaultPreview: 260,
  ratio: 0.26
}

function clamp(width: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(width)))
}

function preferredPreview(total: number, sizes: ColumnSizes, fullscreen: boolean): number {
  const { maxDefaultPreview, ratio } = fullscreen ? FULLSCREEN : COMPACT
  return sizes.preview ?? Math.min(maxDefaultPreview, Math.round(total * ratio))
}

function needsOverlay(total: number, fullscreen: boolean): boolean {
  const { minProjects, minChat, minPreview } = fullscreen ? FULLSCREEN : COMPACT
  return total < minProjects + minChat + minPreview
}

// Limit what is rendered, without overwriting preferred sizes on window resize.
export function chatColumns(
  total: number,
  sizes: ColumnSizes,
  showPreview: boolean,
  fullscreen = true
) {
  const { projects, minProjects, minChat, minPreview } = fullscreen ? FULLSCREEN : COMPACT
  const room = Math.max(minProjects, total - minChat)
  const overlay = showPreview && needsOverlay(total, fullscreen)
  const left = clamp(
    sizes.projects ?? projects,
    minProjects,
    room - (showPreview && !overlay ? minPreview : 0)
  )
  const rightMax = Math.max(minPreview, (overlay ? total : room) - left)
  const right = overlay
    ? rightMax
    : showPreview
      ? clamp(preferredPreview(total, sizes, fullscreen), minPreview, rightMax)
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
    const { maxDefaultPreview } = mode === 'fullscreen' ? FULLSCREEN : COMPACT
    for (const key of ['projects', 'preview'] as const) {
      // Old content panes were much wider. Preserve deliberate file-tree resizes.
      if (key === 'preview' && saved?.fileTree !== true && saved?.preview > maxDefaultPreview)
        continue
      if (Number.isFinite(saved?.[key]) && saved[key] > 0) sizes[key] = saved[key]
    }
  } catch {
    // Storage may be disabled.
  }
  return reactive({ storageKey, sizes, previewOpen: mode === 'fullscreen' })
}

export function useChatColumns(
  fullscreen: Readonly<Ref<boolean>>,
  filesAvailable: () => boolean = () => true
) {
  const panelRef = ref<HTMLElement>()
  const width = ref(0)
  const full = createLayout('fullscreen')
  const docked = createLayout('docked')
  const layout = computed(() => (fullscreen.value ? full : docked))
  // A visible sidebar must never become a full cover over the chat just because
  // the panel shrank. Only an explicit click opens the temporary file picker.
  const narrow = computed(() => needsOverlay(width.value, fullscreen.value))
  const pickerOpen = ref(false)
  watch([narrow, fullscreen, filesAvailable], () => {
    pickerOpen.value = false
  })
  const previewOpen = computed({
    get: () => filesAvailable() && (narrow.value ? pickerOpen.value : layout.value.previewOpen),
    set: (open: boolean) => {
      if (!filesAvailable()) return
      if (narrow.value) pickerOpen.value = open
      else layout.value.previewOpen = open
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
    if (
      side === 'projects' &&
      preview &&
      !overlay &&
      preview < preferredPreview(width.value, sizes, fullscreen.value)
    ) {
      sizes.preview = preview
    }
    sizes[side] = clamp(value, min, max)
  }
  function saveColumns(): void {
    try {
      localStorage.setItem(
        layout.value.storageKey,
        JSON.stringify({ ...layout.value.sizes, fileTree: true })
      )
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
