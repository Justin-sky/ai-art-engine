import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveProjectChatScope, useChatHistory } from '@renderer/composables/useChatHistory'

describe('standalone chat on startup', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('waits for the initial route and only mounts standalone chat on the project-free home screen', () => {
    const main = readFileSync('src/renderer/src/main.ts', 'utf8')
    const app = readFileSync('src/renderer/src/App.vue', 'utf8')
    expect(main).toMatch(/await router\.isReady\(\)[\s\S]*app\.mount\(/)
    expect(app).toContain("!isMarketplace.value && mainView.value === 'home' && !project.isOpen")
    expect(app).toContain('if (active) enterChatOnly()')
    expect(app).toContain('else if (previous) showWorkspace()')
    expect(app).toContain('<ChatPanel v-if="standaloneChat" v-show="!workspacePicker"')
    expect(app).toContain('<ProjectOpenMenu />')
    expect(app).toContain('workspacePicker = !workspacePicker')
    expect(app).not.toMatch(/window\.studio\.(?:createProject|openProject)\(/)
  })

  it('keeps saved conversations and folders without activating a project on relaunch', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value)
    })
    const launch = () => {
      const chat = useChatHistory()
      const scope = resolveProjectChatScope(null, null)
      chat.setWorkspaceScope(scope, null)
      chat.load(scope)
      return chat
    }
    const before = launch()
    const globalSession = before.activeId.value
    before.commitMessages([{ kind: 'user', text: 'global message' }])
    before.persist()
    const folder = before.addExternalProject('D:/Example')!
    const folderSession = before.activeId.value
    before.commitMessages([{ kind: 'user', text: 'project message' }])
    before.persist()

    const after = launch()
    expect(after.activeProject.value).toBeNull()
    expect(after.activeId.value).toBe(globalSession)
    expect(after.activeSession.value?.messages[0]).toMatchObject({ text: 'global message' })
    expect(after.projectTree.value[0]?.scope).toBe(folder.scope)
    after.activateProjectSession(folder.scope, folderSession)
    expect(after.activeProject.value?.rootPath).toBe('D:/Example')
    expect(after.activeSession.value?.messages[0]).toMatchObject({ text: 'project message' })
  })
})
