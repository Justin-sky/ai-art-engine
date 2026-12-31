import { afterEach, expect, it, vi } from 'vitest'
import { restoreChatProject, useChatHistory } from '@renderer/composables/useChatHistory'

afterEach(() => vi.unstubAllGlobals())

it('restores an SSH project and its own history while offline without checking the local filesystem', async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  })
  const isChatProjectDirectory = vi.fn()
  const sshWorkspace = vi.fn()
  vi.stubGlobal('window', { studio: { isChatProjectDirectory, sshWorkspace } })
  async function boot() {
    const chat = useChatHistory()
    await restoreChatProject('')
    chat.setWorkspaceScope('', null)
    chat.loadWorkspaceHistory()
    return chat
  }
  const chat = await boot()
  const local = chat.addExternalProject('D:/project')!
  const localId = chat.activeId.value
  const read = chat.addExternalProject('ssh://a', 'dev · sky')!
  const readId = chat.activeId.value
  chat.commitMessages([{ kind: 'user', text: 'Read me' }])
  chat.persist()
  const write = chat.addExternalProject('ssh://b', 'dev · sky')!
  const writeId = chat.activeId.value
  chat.commitMessages([{ kind: 'user', text: 'Edit me' }])
  chat.persist()
  expect(read.scope).not.toBe(write.scope)
  expect(chat.getSessionWorkspace(readId)).toBe('ssh://a')
  expect(chat.getSessionWorkspace(localId)).toBe(local.rootPath)
  const restored = await boot()
  expect(restored.activeProject.value).toMatchObject({ name: 'dev · sky', rootPath: 'ssh://b' })
  expect(restored.activeId.value).toBe(writeId)
  expect(restored.activeSession.value?.messages[0]).toMatchObject({ text: 'Edit me' })
  restored.activateProjectSession(read.scope, readId)
  expect(restored.activeSession.value?.messages[0]).toMatchObject({ text: 'Read me' })
  expect(restored.getSessionWorkspace(writeId)).toBe('ssh://b')
  expect(isChatProjectDirectory).not.toHaveBeenCalled()
  expect(sshWorkspace).not.toHaveBeenCalled()
})
