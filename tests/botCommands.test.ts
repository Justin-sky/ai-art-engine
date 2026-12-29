import { afterEach, describe, expect, it, vi } from 'vitest'
import { botCommandHandler, type BotSession } from '@renderer/features/chat/botCommands'
import {
  sessionsStorageKey,
  projectsStorageKey,
  useChatHistory
} from '@renderer/composables/useChatHistory'
import { notifyBotEvent, setBotPublisher } from '../src/main/bots/events'
import { createBotHub } from '../packages/bots/index.mjs'

afterEach(() => {
  vi.unstubAllGlobals()
  setBotPublisher()
})

function session(id: string) {
  return { id, title: 'Test ' + id, messages: [], createdAt: 1, updatedAt: 1 }
}

function controls() {
  const rows: BotSession[] = Array.from({ length: 8 }, (_, i) => ({
    scope: 'id:' + i,
    workspace: '/work/' + i,
    session: session('s_' + i)
  }))
  const send = vi.fn().mockResolvedValue(true)
  const stop = vi.fn()
  const handler = botCommandHandler({
    english: () => true,
    sessions: () => rows,
    running: (id) => id === 's_2',
    send,
    stop
  })
  return {
    rows,
    send,
    stop,
    cmd: (text: string, binding = 'feishu', expiresAt = Date.now() + 5000) =>
      handler({ binding, text, expiresAt })
  }
}

describe('remote desktop chats', () => {
  it('routes commands separately per binding, requires selection and never stops every session', async () => {
    const { send, stop, cmd, rows } = controls()
    expect(await cmd('/list')).not.toContain('s_7')
    expect(await cmd('/list 2')).toContain('s_7')
    expect(await cmd('/use s_7')).toContain('Idle')
    expect(await cmd('/stop', 'wecom')).toContain('/use')
    expect(await cmd('/use s_2', 'wecom')).toContain('Running')
    expect(await cmd('/send new task', 'wecom')).toContain('busy')
    await cmd('/stop', 'wecom')
    expect(stop).toHaveBeenCalledExactlyOnceWith('s_2')
    await cmd('/send Continue\nand report')
    expect(send).toHaveBeenCalledExactlyOnceWith(
      rows[7],
      'Continue\nand report',
      expect.any(Number)
    )
    await cmd('/send /goal resume')
    await cmd('/send stale', 'feishu', 0)
    await cmd('/send unknown', 'new-binding')
    await cmd('unrecognized text')
    rows[7].scope = 'id:changed'
    await cmd('/send changed')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('exposes final answers only, with pagination and no private reasoning or tool text', async () => {
    const { rows, cmd } = controls()
    rows[0].session.messages = [
      { kind: 'assistant', text: 'secret' },
      { kind: 'assistant', text: '字'.repeat(400) + 'end', final: true, reasoning: 'secret' },
      { kind: 'assistant', text: 'still streaming', phase: 'stream' }
    ]
    await cmd('/use s_0')
    expect(await cmd('/result')).toBe('1/2\n' + '字'.repeat(400))
    expect(await cmd('/result 2')).toBe('2/2\nend')
    rows.push(rows[0])
    expect(await cmd('/status')).toContain('unique')
  })

  it('finds saved chats across unrelated workspaces and updates them without changing the local view', () => {
    const data = new Map<string, string>()
    const db = {
      get length() {
        return data.size
      },
      key: (i: number) => [...data.keys()][i],
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (key: string) => data.delete(key)
    }
    vi.stubGlobal('localStorage', db)
    data.set(sessionsStorageKey('id:old'), JSON.stringify([session('original')]))
    data.set(sessionsStorageKey('path:/folder'), JSON.stringify([session('external')]))
    data.set(
      projectsStorageKey('id:old'),
      JSON.stringify([{ scope: 'path:/folder', rootPath: '/folder', name: 'folder' }])
    )
    const history = useChatHistory()
    history.setWorkspaceScope('id:open', '/open')
    history.loadWorkspaceHistory()
    const before = history.activeId.value
    const rows = history.botSessions()
    expect(rows.map((r) => r.session.id)).toEqual(
      expect.arrayContaining([before, 'original', 'external'])
    )
    expect(rows.find((r) => r.session.id === 'external')?.workspace).toBe('/folder')
    history.updateSessionById('original', (s) => {
      s.messages.push({ kind: 'user', text: 'hello' })
    })
    expect(history.getSessionById('original')?.messages).toHaveLength(1)
    expect(history.activeId.value).toBe(before)
    expect(history.scope.value).toBe('id:open')
  })
})

describe('desktop bot notifications', () => {
  it('aggregates final text by run, handles pause/review and never sends model drafts or errors', () => {
    const publish = vi.fn()
    setBotPublisher(publish)
    const ids = { sessionId: 'a', runId: '1' }
    notifyBotEvent({ ...ids, type: 'assistant', text: 'private' })
    notifyBotEvent({ ...ids, type: 'final', text: 'ok' })
    notifyBotEvent({ ...ids, runId: '2', type: 'error', message: 'private' })
    notifyBotEvent({ ...ids, type: 'done' })
    notifyBotEvent({
      ...ids,
      type: 'workflow-state',
      workflow: {
        id: 'wf',
        title: 'wf',
        status: 'paused',
        reviewNodeId: 'review',
        createdAt: 1,
        nodes: []
      }
    })
    notifyBotEvent({ ...ids, type: 'final', text: 'private' })
    notifyBotEvent({ ...ids, type: 'done' })
    notifyBotEvent({ ...ids, type: 'done', aborted: true })
    notifyBotEvent({
      type: 'canvas-event',
      event: {
        id: 'event',
        timestamp: 1,
        kind: 'workflow_finished',
        title: 'Canvas',
        summary: 'summary'
      }
    })
    expect(publish.mock.calls.map(([row]) => row.event)).toEqual([
      'failed',
      'completed',
      'approval',
      'cancelled',
      'completed'
    ])
    expect(publish.mock.calls[1][0].preview).toBe('ok')
    expect(JSON.stringify(publish.mock.calls)).not.toContain('private')
  })
  it('sends previews only to opted-in channels on completion', async () => {
    const request = vi.fn().mockImplementation(async () => new Response(null, { status: 204 }))
    const hub = createBotHub({ fetch: request })
    const channel = {
      id: 'a',
      name: 'demo',
      platform: 'webhook',
      endpoint: 'https://example.invalid/secret',
      enabled: true,
      events: ['completed'],
      includePreview: false
    } as const
    const channels = ['a', 'b', 'c'].map((id) => ({
      ...channel,
      id,
      enabled: id !== 'c',
      events: [...channel.events],
      includePreview: id === 'b'
    }))
    hub.publish(channels, { event: 'approval', jobId: '1', project: 'p' })
    hub.publish(channels, {
      event: 'completed',
      jobId: '1',
      project: 'p',
      preview: '文'.repeat(300)
    })
    await hub.close()
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[0][1].body).not.toContain('文')
    expect(JSON.parse(request.mock.calls[1][1].body).preview).toHaveLength(240)
  })
})
