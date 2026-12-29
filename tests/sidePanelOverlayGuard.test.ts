import { describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview-vue'
import {
  CHAT_PANEL_MIN_WIDTH,
  defaultDockChatWidth,
  rebalanceHorizontalColumns,
  registerSidePanelDockApi,
  resolveSidePanelSizeOptions,
  setChatPanelVisible,
  shouldPreventSidePanelDrop,
  shouldPreventSidePanelOverlay,
  sidePanelCollapsed,
  syncSidePanelCollapseState,
  withChatPanelMinimum
} from '../src/renderer/src/editor/workbench/sidePanelCollapse'

function event(partial: {
  panelId?: string | null
  position: string
  kind?: string
  groupPanels?: string[]
}) {
  return {
    position: partial.position,
    kind: partial.kind,
    group: partial.groupPanels ? { panels: partial.groupPanels.map((id) => ({ id })) } : undefined,
    getData: () => (partial.panelId === undefined ? undefined : { panelId: partial.panelId })
  }
}

describe('shouldPreventSidePanelOverlay', () => {
  it('ignores non-side-panel drags', () => {
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'workspace', position: 'center', groupPanels: ['workspace'] })
      )
    ).toBe(false)
  })

  it('allows stacking side panels top/bottom', () => {
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'assets', position: 'bottom', groupPanels: ['inspector'] })
      )
    ).toBe(false)
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'inspector', position: 'top', groupPanels: ['assets'] })
      )
    ).toBe(false)
  })

  it('blocks half-screen left/right overlays but allows center tab merge', () => {
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'assets', position: 'left', groupPanels: ['inspector'] })
      )
    ).toBe(true)
    // center = merge into the other side panel's group (tab group), so it is allowed
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'assets', position: 'center', groupPanels: ['inspector'] })
      )
    ).toBe(false)
  })

  it('blocks overlays onto workspace or edge docks', () => {
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'assets', position: 'right', groupPanels: ['workspace'] })
      )
    ).toBe(true)
    expect(
      shouldPreventSidePanelOverlay(event({ panelId: 'assets', position: 'left', kind: 'edge' }))
    ).toBe(true)
  })

  it('blocks solo panel dropping onto itself (dockview would no-op after showing gray)', () => {
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'inspector', position: 'bottom', groupPanels: ['inspector'] })
      )
    ).toBe(true)
    expect(
      shouldPreventSidePanelOverlay(
        event({ panelId: 'assets', position: 'top', groupPanels: ['assets'] })
      )
    ).toBe(true)
  })
})

describe('shouldPreventSidePanelDrop', () => {
  it('never cancels top/bottom/center even if target group looks non-side', () => {
    expect(
      shouldPreventSidePanelDrop(
        event({ panelId: 'inspector', position: 'bottom', groupPanels: ['workspace'] })
      )
    ).toBe(false)
    expect(
      shouldPreventSidePanelDrop(
        event({ panelId: 'inspector', position: 'top', groupPanels: ['assets'] })
      )
    ).toBe(false)
    expect(
      shouldPreventSidePanelDrop(
        event({ panelId: 'inspector', position: 'center', groupPanels: ['assets'] })
      )
    ).toBe(false)
  })

  it('still blocks left/right and edge drops for side panels', () => {
    expect(
      shouldPreventSidePanelDrop(
        event({ panelId: 'inspector', position: 'left', groupPanels: ['assets'] })
      )
    ).toBe(true)
    expect(
      shouldPreventSidePanelDrop(event({ panelId: 'inspector', position: 'bottom', kind: 'edge' }))
    ).toBe(true)
  })

  it('blocks solo self drops so gray cannot lie about a move', () => {
    expect(
      shouldPreventSidePanelDrop(
        event({ panelId: 'assets', position: 'bottom', groupPanels: ['assets'] })
      )
    ).toBe(true)
  })
})

describe('rebalanceHorizontalColumns & setChatPanelVisible', () => {
  function createMockDock(totalWidth = 1600) {
    const calls: Array<{ id: string; width: number }> = []
    const makePanel = (id: string, initialW: number, visible = true) => {
      const state = { width: initialW, isVisible: visible }
      const groupApi = {
        setVisible(v: boolean) {
          state.isVisible = v
        }
      }
      const group = { id: `group-${id}`, api: groupApi }
      return {
        id,
        group,
        api: {
          id,
          get width() {
            return state.width
          },
          get isVisible() {
            return state.isVisible
          },
          group,
          setActive() {},
          setSize({ width }: { width: number }) {
            state.width = width
            calls.push({ id, width })
          }
        }
      }
    }
    const panels: Record<string, ReturnType<typeof makePanel>> = {
      assets: makePanel('assets', 270, true),
      workspace: makePanel('workspace', 400, true),
      inspector: makePanel('inspector', 290, true),
      chat: makePanel('chat', 640, true)
    }
    const dock = {
      width: totalWidth,
      getPanel(id: string) {
        return panels[id]
      }
    } as unknown as DockviewApi
    return { dock, panels, calls }
  }

  it('sizes columns strictly left-to-right so inspector and chat never steal from each other', () => {
    sidePanelCollapsed.assets = false
    sidePanelCollapsed.inspector = false
    const { dock, calls } = createMockDock(1600)
    rebalanceHorizontalColumns(dock, { assets: 270, inspector: 290, chat: 640 })
    expect(calls).toEqual([
      { id: 'assets', width: 270 },
      { id: 'workspace', width: 400 },
      { id: 'inspector', width: 290 },
      { id: 'chat', width: 640 }
    ])
  })

  it('preserves inspector width and transfers chat width to/from workspace when toggling chat', () => {
    sidePanelCollapsed.assets = false
    sidePanelCollapsed.inspector = false
    const { dock, panels } = createMockDock(1600)

    setChatPanelVisible(dock, false, 700)
    expect(panels.chat.api.isVisible).toBe(false)
    expect(panels.assets.api.width).toBe(270)
    expect(panels.inspector.api.width).toBe(290)
    expect(panels.workspace.api.width).toBe(1040)

    // Simulate the hidden panel reporting a transient incorrect width.
    panels.chat.api.setSize({ width: 0 })
    setChatPanelVisible(dock, true, 700)
    expect(panels.chat.api.isVisible).toBe(true)
    expect(panels.assets.api.width).toBe(270)
    expect(panels.inspector.api.width).toBe(290)
    expect(panels.chat.api.width).toBe(640)
    expect(panels.workspace.api.width).toBe(400)
  })

  it('uses three columns where possible and leaves room for the canvas', () => {
    expect(defaultDockChatWidth(1920, 320, 340)).toBe(700)
    expect(defaultDockChatWidth(1600, 272, 288)).toBe(640)
    expect(defaultDockChatWidth(1440, 245, 259)).toBe(616)
    expect(defaultDockChatWidth(1366, 232, 246)).toBe(568)
    expect(defaultDockChatWidth(1366, 0, 246)).toBe(640)
    expect(defaultDockChatWidth(1056, 220, 240)).toBe(408)
  })

  it('clamps oversize panels in compact windows without exceeding the dock width', () => {
    sidePanelCollapsed.assets = false
    sidePanelCollapsed.inspector = false
    const { dock, panels } = createMockDock(1056)
    rebalanceHorizontalColumns(dock, { assets: 320, inspector: 340, chat: 700 })
    expect(panels.chat.api.width).toBe(CHAT_PANEL_MIN_WIDTH)
    expect(panels.workspace.api.width).toBeGreaterThanOrEqual(160)
    expect(Object.values(panels).reduce((sum, panel) => sum + panel.api.width, 0)).toBe(1056)
  })

  it('upgrades the legacy minimum without rewriting the saved column sizes', () => {
    const layout = {
      panels: { chat: { id: 'chat', minimumWidth: 240, maximumWidth: 320 } },
      grid: { width: 1640 }
    } as Parameters<DockviewApi['fromJSON']>[0]
    const healed = withChatPanelMinimum(layout)
    expect(healed.panels.chat.minimumWidth).toBe(408)
    expect(healed.panels.chat.maximumWidth).toBeUndefined()
    expect(healed.grid).toBe(layout.grid)
    expect(layout.panels.chat.minimumWidth).toBe(240)
    expect(withChatPanelMinimum(healed)).toBe(healed)
  })

  it('skips deferred sidebar visibility changes until the user leaves chat-only mode', () => {
    // Dockview exits maximization on every setVisible call, even if visibility is unchanged.
    let maximized = true
    const setVisible = vi.fn(() => {
      maximized = false
    })
    const group = { api: { setVisible } }
    const dock = {
      hasMaximizedGroup: () => maximized,
      getPanel: (id: string) => ({
        id,
        group,
        api: { group, setActive() {}, onDidDimensionsChange: () => ({ dispose() {} }) }
      })
    } as unknown as DockviewApi
    try {
      syncSidePanelCollapseState(dock, resolveSidePanelSizeOptions)
      expect(maximized).toBe(true)
      expect(setVisible).not.toHaveBeenCalled()

      maximized = false
      syncSidePanelCollapseState(dock, resolveSidePanelSizeOptions)
      expect(setVisible).toHaveBeenCalled()
    } finally {
      registerSidePanelDockApi(null)
    }
  })

  it('does not resize or remember a maximized panel', () => {
    const { dock, panels, calls } = createMockDock(1600)
    setChatPanelVisible(dock, false)
    setChatPanelVisible(dock, true)
    panels.chat.api.setSize({ width: 1600 })
    calls.length = 0
    dock.hasMaximizedGroup = () => true
    rebalanceHorizontalColumns(dock, { chat: 700 })
    setChatPanelVisible(dock, false)
    expect(calls).toEqual([])
    expect(panels.chat.api.isVisible).toBe(true)
    dock.hasMaximizedGroup = () => false
    setChatPanelVisible(dock, true)
    expect(panels.chat.api.width).toBe(640)
  })
})
