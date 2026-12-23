import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { chatColumns, useChatColumns } from '../src/renderer/src/features/chat/chatColumns'

function mockPanels() {
  const snapshots = new Map<string, string>()
  const disconnect = vi.fn()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => snapshots.get(key) ?? 'not valid json',
    setItem: (key: string, value: string) => snapshots.set(key, value)
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect = disconnect
    }
  )
  const scope = effectScope()
  const fullscreen = ref(true)
  const available = ref(true)
  const hasTabs = ref(false)
  const create = async (clientWidth = 1360) => {
    const state = scope.run(() =>
      useChatColumns(
        fullscreen,
        () => available.value,
        () => hasTabs.value
      )
    )!
    state.panelRef.value = { clientWidth } as HTMLElement
    await nextTick()
    return state
  }
  return { snapshots, disconnect, scope, fullscreen, available, hasTabs, create }
}

describe('chat columns', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fits three columns, lets the middle absorb either change, and preserves a usable chat width', () => {
    const layout = (projects?: number, preview?: number) =>
      chatColumns(1148, { projects, preview }, true)
    const initial = layout()
    expect(initial.projects.width).toBe(226)
    expect(initial.preview.width).toBe(241)
    expect(layout(320).preview.width).toBe(initial.preview.width)
    expect(layout(320, 450).projects.width).toBe(320)
    expect(layout(320, 900).preview.width).toBe(1148 - 320 - 352)
    expect(layout(-100, -100).projects.width).toBe(initial.projects.min)
    expect(layout(-100, -100).preview.width).toBe(initial.preview.min)
    expect(initial.projects.max + initial.preview.width).toBe(1148 - 352)
  })

  it('caps the default tree width on wide windows while allowing wider manual sizes', () => {
    expect(chatColumns(1840, {}, true).preview.width).toBe(300)
    expect(chatColumns(1240, {}, true, false).preview.width).toBe(260)
    expect(chatColumns(1840, { preview: 430 }, true).preview.width).toBe(430)
    expect(chatColumns(1240, { preview: 315 }, true, false).preview.width).toBe(315)
    expect(chatColumns(744, {}, true).preview).toMatchObject({ width: 196, overlay: false })
    expect(chatColumns(743, {}, true).preview.overlay).toBe(true)
  })

  it('makes room for tabs and the tree together while protecting the project and chat columns', () => {
    for (const [total, full, expected] of [
      [1360, true, 490],
      [2400, true, 760],
      [720, false, 284],
      [640, false, 204],
      [1600, false, 620]
    ] as const) {
      const { projects, preview } = chatColumns(total, {}, true, full, true)
      expect(preview).toMatchObject({ width: expected, overlay: false })
      expect(projects.width).toBe(chatColumns(total, {}, true, full).projects.width)
      expect(total - projects.width - preview.width).toBeGreaterThanOrEqual(full ? 352 : 240)
    }
    expect(chatColumns(1360, { preview: 560 }, true, true, true).preview.width).toBe(560)
    expect(chatColumns(408, {}, true, false, true).preview).toMatchObject({
      overlay: true,
      width: 240
    })
  })

  it('shows attachments without a project across resizes and mode changes until explicitly hidden', async () => {
    const { scope, fullscreen, available, hasTabs, create } = mockPanels()
    available.value = false
    const state = await create()
    expect(state.previewOpen.value).toBe(false)
    hasTabs.value = true
    expect(state.columns.value.preview.width).toBe(490)
    fullscreen.value = false
    state.panelRef.value = { clientWidth: 408 } as HTMLElement
    await nextTick()
    expect(state.columns.value.preview).toMatchObject({ overlay: true, width: 240 })
    fullscreen.value = true
    state.panelRef.value = { clientWidth: 1360 } as HTMLElement
    await nextTick()
    expect(state.previewOpen.value).toBe(true)
    state.previewOpen.value = false
    fullscreen.value = false
    expect(state.columns.value.preview.width).toBe(0)
    hasTabs.value = false
    expect(state.previewOpen.value).toBe(false)
    hasTabs.value = true
    expect(state.previewOpen.value).toBe(true)
    scope.stop()
  })

  it('keeps the file picker and tree visibility independent from an open document', async () => {
    const { scope, fullscreen, hasTabs, create } = mockPanels()
    const state = await create()
    state.previewOpen.value = false
    hasTabs.value = true
    expect(state.previewOpen.value).toBe(true)
    hasTabs.value = false
    expect(state.previewOpen.value).toBe(false)
    state.previewOpen.value = true
    hasTabs.value = true
    state.previewOpen.value = false
    hasTabs.value = false
    expect(state.previewOpen.value).toBe(true)
    fullscreen.value = false
    state.panelRef.value = { clientWidth: 408 } as HTMLElement
    await nextTick()
    state.previewOpen.value = true
    hasTabs.value = true
    expect(state.previewOpen.value).toBe(true)
    hasTabs.value = false
    expect(state.previewOpen.value).toBe(false)
    scope.stop()
  })

  it('resizes, saves and resets content separately from the tree in each layout', async () => {
    const { scope, fullscreen, hasTabs, create } = mockPanels()
    const state = await create()
    state.resizeColumn('preview', 270)
    hasTabs.value = true
    state.resizeColumn('preview', 510)
    state.saveColumns()
    fullscreen.value = false
    state.resizeColumn('preview', 420)
    state.saveColumns()
    const restored = await create()
    expect(restored.columns.value.preview.width).toBe(420)
    fullscreen.value = true
    expect(restored.columns.value.preview.width).toBe(510)
    restored.resetColumn('preview')
    expect(restored.columns.value.preview.width).toBe(490)
    hasTabs.value = false
    expect(restored.columns.value.preview.width).toBe(270)
    const loaded = await create()
    expect(loaded.columns.value.preview.width).toBe(270)
    hasTabs.value = true
    expect(loaded.columns.value.preview.width).toBe(490)
    fullscreen.value = false
    expect(loaded.columns.value.preview.width).toBe(420)
    scope.stop()
  })

  it('keeps projects open with a narrow preview overlay and restores both widths as the window grows', () => {
    const sizes = { projects: 310, preview: 432 }
    const compact = chatColumns(720, sizes, true)
    expect(compact.projects.width).toBe(310)
    expect(compact.preview.overlay).toBe(true)
    expect(compact.preview.width).toBe(410)
    const expanded = chatColumns(1260, sizes, true)
    expect(expanded.projects.width).toBe(310)
    expect(expanded.preview.width).toBe(432)
    expect(chatColumns(1260, sizes, false).projects.width).toBe(310)
    expect(chatColumns(1260, sizes, false).preview.width).toBe(0)
  })

  it('uses three compact columns when there is room and only covers messages below that width', () => {
    for (const width of [408, 510, 575, 576, 607, 608, 660, 720, 900]) {
      const { projects, preview } = chatColumns(width, {}, true, false)
      expect(projects.width).toBeGreaterThanOrEqual(168)
      expect(preview.overlay).toBe(width < 576)
      if (preview.overlay) {
        expect(preview.width).toBe(width - projects.width)
      } else {
        expect(preview.width).toBeGreaterThanOrEqual(168)
        expect(width - projects.width - preview.width).toBeGreaterThanOrEqual(240)
        expect(projects.max + preview.width).toBe(width - 240)
        expect(preview.max + projects.width).toBe(width - 240)
      }
    }
    expect(chatColumns(720, {}, false, false).projects.width).toBe(196)
    expect(chatColumns(720, {}, true, false).preview.width).toBe(187)
  })

  it('keeps the center visible on shrink, with a temporary file picker independent of the sidebar', async () => {
    const { scope, fullscreen, create } = mockPanels()
    fullscreen.value = false
    const state = await create(720)
    state.previewOpen.value = true
    state.panelRef.value = { clientWidth: 408 } as HTMLElement
    await nextTick()
    expect(state.previewOpen.value).toBe(false)
    state.previewOpen.value = true
    expect(state.columns.value.preview.overlay).toBe(true)
    state.previewOpen.value = false
    state.panelRef.value = { clientWidth: 720 } as HTMLElement
    await nextTick()
    expect(state.previewOpen.value).toBe(true)
    expect(state.columns.value.preview.overlay).toBe(false)
    scope.stop()
  })

  it('hides the file tree without losing the active mode preference when no project is available', async () => {
    const available = ref(true)
    const { scope, fullscreen } = mockPanels()
    const state = scope.run(() => useChatColumns(fullscreen, () => available.value))!
    state.panelRef.value = { clientWidth: 1200 } as HTMLElement
    await nextTick()
    expect(state.previewOpen.value).toBe(true)
    available.value = false
    expect(state.previewOpen.value).toBe(false)
    expect(state.columns.value.preview).toMatchObject({ width: 0, overlay: false })
    state.previewOpen.value = false
    available.value = true
    expect(state.previewOpen.value).toBe(true)
    state.previewOpen.value = false
    fullscreen.value = false
    expect(state.previewOpen.value).toBe(false)
    state.previewOpen.value = true
    available.value = false
    expect(state.previewOpen.value).toBe(false)
    available.value = true
    expect(state.previewOpen.value).toBe(true)
    fullscreen.value = true
    expect(state.previewOpen.value).toBe(false)
    scope.stop()
  })

  it('drops oversized legacy content widths only, preserving projects, custom sizes and reset', async () => {
    const key = 'studio.chat.fullscreen.columns.v1'
    const docked = 'studio.chat.docked.columns.v1'
    const { snapshots, scope, fullscreen, create } = mockPanels()
    snapshots.set(key, JSON.stringify({ projects: 254, preview: 576 }))
    snapshots.set(docked, JSON.stringify({ projects: 180, preview: 365 }))
    const state = await create(1160)
    expect(state.columns.value.projects.width).toBe(254)
    expect(state.columns.value.preview.width).toBe(244)
    state.resizeColumn('preview', 416)
    state.saveColumns()
    const restored = await create(1160)
    expect(restored.columns.value.preview.width).toBe(416)
    restored.resetColumn('preview')
    expect(restored.columns.value.preview.width).toBe(244)
    expect(JSON.parse(snapshots.get(key)!)).not.toHaveProperty('preview')
    fullscreen.value = false
    const compact = await create(780)
    compact.previewOpen.value = true
    expect(compact.columns.value.projects.width).toBe(180)
    expect(compact.columns.value.preview.width).toBe(203)
    compact.resizeColumn('preview', 320)
    compact.resetColumn('preview')
    expect(compact.columns.value.preview.width).toBe(203)
    scope.stop()
  })

  it('keeps the default width adaptive after dragging the left divider on wide screens', async () => {
    const { scope, create } = mockPanels()
    const state = await create(1920)
    state.resizeColumn('projects', 260)
    state.saveColumns()
    expect((await create(1160)).columns.value.preview.width).toBe(244)
    scope.stop()
  })

  it('remembers widths per mode, ignores bad storage, and observes both modes until unmount', async () => {
    const { disconnect, scope, fullscreen, create } = mockPanels()
    const first = await create()
    expect(first.columns.value.projects.width).toBe(226)
    first.resizeColumn('projects', 298)
    first.resizeColumn('preview', 533)
    first.saveColumns()
    const narrow = await create(1000)
    expect(narrow.columns.value.preview.width).toBe(350)
    narrow.resizeColumn('projects', 240)
    expect(narrow.columns.value.preview.width).toBe(350)
    expect(narrow.columns.value.projects.width).toBe(240)
    const restored = await create()
    expect(restored.columns.value.projects.width).toBe(298)
    expect(restored.columns.value.preview.width).toBe(533)
    restored.resetColumn('projects')
    expect(restored.columns.value.projects.width).toBe(226)
    expect(restored.columns.value.preview.width).toBe(533)
    restored.previewOpen.value = false
    expect(restored.columns.value.projects.width).toBe(226)
    expect(restored.columns.value.preview.width).toBe(0)
    restored.previewOpen.value = true
    expect(restored.columns.value.preview.width).toBe(533)
    fullscreen.value = false
    await nextTick()
    expect(disconnect).not.toHaveBeenCalled()
    expect(restored.previewOpen.value).toBe(false)
    expect(restored.columns.value.projects.width).toBe(196)
    restored.previewOpen.value = true
    restored.resizeColumn('projects', 182)
    restored.resizeColumn('preview', 250)
    restored.saveColumns()
    fullscreen.value = true
    expect(restored.columns.value.projects.width).toBe(226)
    expect(restored.columns.value.preview.width).toBe(533)
    restored.previewOpen.value = false
    fullscreen.value = false
    expect(restored.previewOpen.value).toBe(true)
    expect(restored.columns.value.preview.width).toBe(250)
    const docked = await create(720)
    expect(docked.columns.value.projects.width).toBe(182)
    expect(docked.previewOpen.value).toBe(false)
    docked.previewOpen.value = true
    expect(docked.columns.value.preview.width).toBe(250)
    scope.stop()
    expect(disconnect).toHaveBeenCalledTimes(4)
  })
})
