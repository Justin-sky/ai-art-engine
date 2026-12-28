import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  resolveProjectChatScope,
  restoreChatProject,
  useChatHistory
} from '@renderer/composables/useChatHistory'

describe('standalone chat on startup', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('waits for the initial route and only mounts standalone chat on the project-free home screen', () => {
    const main = readFileSync('src/renderer/src/main.ts', 'utf8')
    const app = readFileSync('src/renderer/src/App.vue', 'utf8')
    expect(main).toMatch(
      /await router\.isReady\(\)[\s\S]*await restoreStartupState\(router\)[\s\S]*app\.mount\(/
    )
    expect(app).toContain("!isMarketplace.value && mainView.value === 'home' && !project.isOpen")
    expect(app).toContain('if (active) enterChatOnly()')
    expect(app).toContain('else if (previous) showWorkspace()')
    expect(app).toContain('<ChatPanel v-if="standaloneChat" v-show="!workspacePicker"')
    expect(app).toContain('<ProjectOpenMenu />')
    expect(app).toContain('workspacePicker = !workspacePicker')
    expect(app).not.toMatch(/window\.studio\.(?:createProject|openProject)\(/)
  })

  it('releases the closed studio and cancels only the departing session', () => {
    const app = readFileSync('src/renderer/src/App.vue', 'utf8')
    const panel = readFileSync('src/renderer/src/components/ChatPanel.vue', 'utf8')
    expect(app).toContain("project.isOpen ? ['HomeView', 'StudioView'] : ['HomeView']")
    const switchScope = panel.slice(
      panel.indexOf('watch(currentProjectChatScope,'),
      panel.indexOf('watch([() => project.sessionEpoch')
    )
    expect(switchScope).toContain('const previousId = activeId.value')
    expect(switchScope).toContain('rt.clientAbortSeq++')
    expect(switchScope).toContain("settleSessionMcpTasks(previousId, 'GRAPH_CANCELLED')")
    expect(switchScope).toContain('abortHarnessTask?.(previousId)')
    expect(switchScope).not.toContain('abortPendingMcpTasks()')
  })

  it('binds ordinary and swarm jobs to their own workspace before asynchronous preflight', () => {
    const panel = readFileSync('src/renderer/src/components/ChatPanel.vue', 'utf8')
    const run = panel.slice(
      panel.indexOf('async function runTask('),
      panel.indexOf('function setSwarm(')
    )
    expect(run).toMatch(
      /const effectiveWorkspace = team\?\.remote \? '' : getSessionWorkspace\(targetSessionId\)[\s\S]*await refreshStatus\(\)/
    )
    expect(run).toContain('workspace: effectiveWorkspace')
    expect(run).not.toContain('workspace.value')
    expect(run).toContain('sessionSandboxRestricted(targetSessionId)')
    expect(panel).toContain("scope === null || readSandboxRestricted(scope || 'global')")
    expect(panel).not.toMatch(/getSessionScope\([^)]*\) \|\| effectiveSandboxProjectScope/)
  })

  it('restores the selected folder and conversation, including switching back to global chat', async () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    })
    const isChatProjectDirectory = vi.fn().mockResolvedValue(true)
    vi.stubGlobal('window', { studio: { isChatProjectDirectory } })
    const launch = async () => {
      const chat = useChatHistory()
      const scope = resolveProjectChatScope(null, null)
      await restoreChatProject(scope)
      chat.setWorkspaceScope(scope, null)
      chat.loadWorkspaceHistory()
      return chat
    }
    const before = await launch()
    const globalSession = before.activeId.value
    before.commitMessages([{ kind: 'user', text: 'global message' }])
    before.persist()
    const folder = before.addExternalProject('D:/Example')!
    const folderSession = before.activeId.value
    before.commitMessages([{ kind: 'user', text: 'project message' }])
    before.persist()

    before.create()
    before.addExternalProject('D:/Other')
    before.activateProjectSession(folder.scope, folderSession)

    const after = await launch()
    expect(isChatProjectDirectory).toHaveBeenCalledWith('D:/Example')
    expect(after.activeId.value).toBe(folderSession)
    expect(after.activeProject.value?.rootPath).toBe('D:/Example')
    expect(after.activeSession.value?.messages[0]).toMatchObject({ text: 'project message' })
    expect(after.getSessionScope(globalSession)).toBe('')
    expect(after.getSessionWorkspace(globalSession)).toBe('')
    expect(after.getSessionWorkspace(folderSession)).toBe('D:/Example')
    expect(after.getSessionScope('missing')).toBeNull()

    after.activateProjectSession('', globalSession)
    expect(after.activeId.value).toBe(globalSession)
    const global = await launch()
    expect(global.activeProject.value).toBeNull()
    expect(global.activeId.value).toBe(globalSession)
    expect(global.activeSession.value?.messages[0]).toMatchObject({ text: 'global message' })
    expect(global.projectTree.value.map((p) => p.scope)).toContain(folder.scope)

    global.activateProjectSession(folder.scope, folderSession)
    isChatProjectDirectory.mockResolvedValue(false)
    const missing = await launch()
    expect(missing.activeProject.value).toBeNull()
    expect(missing.activeId.value).toBe(globalSession)
    expect(missing.getSessionById(folderSession)?.messages[0]).toMatchObject({
      text: 'project message'
    })
    isChatProjectDirectory.mockClear()
    await launch()
    expect(isChatProjectDirectory).not.toHaveBeenCalled()
  })
})
