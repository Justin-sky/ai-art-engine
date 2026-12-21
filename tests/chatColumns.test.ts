import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { chatColumns, useChatColumns } from '../src/renderer/src/features/chat/chatColumns'

describe('chat columns', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fits three columns, lets the middle absorb either change, and preserves a usable chat width', () => {
    const layout = (projects?: number, preview?: number) =>
      chatColumns(1148, { projects, preview }, true)
    const initial = layout()
    expect(initial.projects.width).toBe(226)
    expect(initial.preview.width).toBe(413)
    expect(layout(320).preview.width).toBe(initial.preview.width)
    expect(layout(320, 450).projects.width).toBe(320)
    expect(layout(320, 900).preview.width).toBe(1148 - 320 - 352)
    expect(layout(-100, -100).projects.width).toBe(initial.projects.min)
    expect(layout(-100, -100).preview.width).toBe(initial.preview.min)
    expect(initial.projects.max + initial.preview.width).toBe(1148 - 352)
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
    for (const width of [408, 510, 607, 608, 660, 720, 900]) {
      const { projects, preview } = chatColumns(width, {}, true, false)
      expect(projects.width).toBeGreaterThanOrEqual(168)
      expect(preview.overlay).toBe(width < 608)
      if (preview.overlay) {
        expect(preview.width).toBe(width - projects.width)
      } else {
        expect(preview.width).toBeGreaterThanOrEqual(200)
        expect(width - projects.width - preview.width).toBeGreaterThanOrEqual(240)
        expect(projects.max + preview.width).toBe(width - 240)
        expect(preview.max + projects.width).toBe(width - 240)
      }
    }
    expect(chatColumns(720, {}, false, false).projects.width).toBe(196)
    expect(chatColumns(720, {}, true, false).preview.width).toBe(230)
  })

  it('remembers widths per mode, ignores bad storage, and observes both modes until unmount', async () => {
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
    const create = async (clientWidth = 1360) => {
      const state = scope.run(() => useChatColumns(fullscreen))!
      state.panelRef.value = { clientWidth } as HTMLElement
      await nextTick()
      return state
    }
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
