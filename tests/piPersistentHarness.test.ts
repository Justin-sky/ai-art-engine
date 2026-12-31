import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AskUserQuestion, HarnessEvent, HarnessRunInput } from '../src/shared/ipc'
import { createAgentWorkflow } from '../src/shared/agentWorkflow'
import { workflowCanvasKey } from '../src/shared/workflowCanvas'
import { defaultRsiConfig } from '../src/shared/rsi'
import { loadPiSession, savePiSession } from '../src/main/agent/piSessionStore'
import { stringifyPiToolStartArgs } from '../src/main/agent/piToolPreview'

// 保留实际 Pi SDK、工具执行、会话落盘与调度逻辑，只隔离桌面服务及外部网络。
const desktop = vi.hoisted(() => ({
  home: '',
  events: [] as HarnessEvent[],
  questions: [] as AskUserQuestion[],
  quit: () => {}
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => desktop.home,
    on: (name: string, callback: () => void) => {
      if (name === 'will-quit') desktop.quit = callback
    }
  },
  nativeImage: undefined
}))
vi.mock('../src/main/broadcast', () => ({
  broadcastToAllWindows: (_channel: string, event: HarnessEvent | AskUserQuestion) => {
    if ('question' in event) desktop.questions.push(event)
    else if (event.type === 'workflow-state') desktop.events.push(structuredClone(event))
    else desktop.events.push(event)
  }
}))
vi.mock('../src/main/services/dshPaths', () => ({
  dshHome: () => desktop.home,
  dshSkillsDir: () => join(desktop.home, 'skills')
}))
vi.mock('../src/main/services/claudeSkillRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/main/services/claudeSkillRuntime')>()),
  cleanupLegacyDshSkills: vi.fn(),
  preprocessSkillInvocation: ({ taskText }: { taskText: string }) => ({ taskText })
}))
vi.mock('../src/main/services/skillMarketService', () => ({ listInstalledWorkflows: () => [] }))
vi.mock('../src/main/services/githubSkillInstaller', () => ({}))
vi.mock('../src/main/services/webArticleExtractService', () => ({}))
vi.mock('../src/main/services/webSearchService', () => ({}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { isOpen: () => false, getOpenProjectState: () => null }
}))
vi.mock('../src/main/services/settingsService', () => ({
  settingsService: {
    getRecent: () => [],
    get: () => ({
      models: {
        providers: [
          {
            id: 'test-provider',
            providerKind: 'openai',
            enabled: true,
            apiKey: 'test-key',
            baseUrl: 'https://provider.invalid/v1',
            modalities: {
              text: {
                selectedModelIds: ['gpt-4o', 'gpt-5.4-pro', 'gpt-5-mini', 'private', 'small'],
                catalog: {
                  'gpt-5.4-pro': { capabilities: { context_length: 200_000 } },
                  'gpt-5.4': { capabilities: { context_length: 98_765 } },
                  'gpt-5.4-mini': { capabilities: { context_length: 81_920 } },
                  small: { capabilities: { context_length: 8_192 } }
                }
              }
            }
          }
        ]
      }
    })
  }
}))
vi.mock('../src/main/services/mcpServerService', () => ({
  callInProcessMcpTool: vi.fn(),
  renderChatDrawing: vi.fn(),
  getMcpServerInfo: () => ({ running: true }),
  listConfiguredExternalMcpServers: () => [],
  listInProcessStudioAndBlenderTools: () => [],
  registerHarnessRunAccess: vi.fn(),
  releaseHarnessRunAccess: vi.fn(),
  setActiveHarnessRun: vi.fn(),
  clearActiveHarnessRun: vi.fn(),
  setWorkerSlotActiveHarnessRun: vi.fn(),
  clearWorkerSlotActiveHarnessRun: vi.fn(),
  abortActiveMcpCanvasRuns: vi.fn(),
  syncActiveCanvasFromWorkspaceContext: vi.fn(),
  setCanvasTaskSettledHook: vi.fn(),
  setMcpToolSettledHook: vi.fn(),
  setHarnessScheduleHandlers: vi.fn()
}))

const sessionId = 'persistent-run'
const start: HarnessRunInput = {
  sessionId,
  task: '检查交付物',
  mode: 'craft',
  persistentMode: true,
  providerId: 'test-provider',
  model: 'gpt-4o'
}
const request = vi.fn<typeof fetch>()
let service: typeof import('../src/main/agent/piHarnessService')

function goalCall(action: 'update' | 'complete' | 'pause', summary?: string, content?: string) {
  const tool = {
    index: 0,
    id: `call_${action}`,
    type: 'function',
    function: { name: 'goal_manage', arguments: JSON.stringify({ action, summary }) }
  }
  const choices = [{ delta: { content, tool_calls: [tool] }, finish_reason: 'tool_calls' }]
  return new Response(`data: ${JSON.stringify({ choices })}\n\ndata: [DONE]\n\n`, {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

function waitForIdle(timeout = 5_000) {
  return vi.waitFor(async () => expect((await service.getHarnessStatus()).running).toBe(false), {
    timeout
  })
}

beforeEach(async () => {
  // Git for Windows needs room for its worktree metadata under a long sandbox TEMP.
  desktop.home = realpathSync.native(mkdtempSync(join(tmpdir(), 'pi-')))
  desktop.events.length = 0
  desktop.questions.length = 0
  request.mockReset().mockResolvedValueOnce(goalCall('update', '已核对目录'))
  vi.stubGlobal('fetch', request)
  vi.resetModules()
  service = await import('../src/main/agent/piHarnessService')
})

afterEach(async () => {
  service.abortHarnessTask(sessionId)
  await waitForIdle()
  vi.unstubAllGlobals()
  rmSync(desktop.home, { recursive: true, force: true })
})

describe('Pi 文件工具预览', () => {
  function toolStream(name: string) {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c
      }
    })
    request.mockReset().mockResolvedValueOnce(
      new Response(body, {
        headers: { 'Content-Type': 'text/event-stream' }
      })
    )
    const encoder = new TextEncoder()
    return {
      send(fragment: string, finish = false) {
        const tool = {
          index: 0,
          id: 'preview-call',
          type: 'function',
          function: { name, arguments: fragment }
        }
        const choices = [
          { delta: { tool_calls: [tool] }, finish_reason: finish ? 'tool_calls' : null }
        ]
        controller.enqueue(encoder.encode('data: ' + JSON.stringify({ choices }) + '\n\n'))
      },
      close() {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      }
    }
  }

  function previews() {
    return desktop.events.filter((e) => e.type === 'tool_preview')
  }

  it('写入大文件时提前展示完整路径，正文增量不重复推送，不截断真实写入', async () => {
    const stream = toolStream('write')
    request.mockResolvedValueOnce(goalCall('complete', '已写入'))
    await service.runHarnessTask({ ...start, workspace: desktop.home })
    const file = join(desktop.home, 'preview.txt')
    const chunk = 'private body '.repeat(1100)
    const args = JSON.stringify({ path: 'preview.txt' })
    try {
      stream.send('{"path":"pre')
      await vi.waitFor(() => expect(previews()).toMatchObject([{ name: 'write' }]))
      expect(previews()[0].args).toBeUndefined()
      stream.send('view.txt","content":"')
      await vi.waitFor(() => expect(previews().at(-1)?.args).toBe(args))
      expect(existsSync(file)).toBe(false)
      expect(desktop.events.some((e) => e.type === 'tool' && e.name === 'write')).toBe(false)
      for (let i = 0; i < 20; i++) stream.send(chunk)
      stream.send('"}', true)
    } finally {
      stream.close()
    }
    await waitForIdle()
    expect(readFileSync(file, 'utf8')).toBe(chunk.repeat(20))
    expect(previews()).toMatchObject([{ name: 'write' }, { name: 'write', args }, { name: '' }])
    expect(JSON.stringify(previews())).not.toContain('private body')
    const startIndex = desktop.events.findIndex(
      (e) => e.type === 'tool' && e.name === 'write' && e.state === 'start'
    )
    expect(startIndex).toBeGreaterThan(desktop.events.indexOf(previews().at(-1)!))
    expect(desktop.events[startIndex]).toMatchObject({ args })
  })

  it('流式检索参数脱敏，取消后清除预览且不残留真实工具事件', async () => {
    const stream = toolStream('search')
    await service.runHarnessTask(start)
    try {
      stream.send('{"query":"token=private-value","path":"config')
      await vi.waitFor(() => expect(previews().at(-1)?.args).toContain('token=***'))
      expect(JSON.stringify(previews())).not.toContain('private-value')
    } finally {
      service.abortHarnessTask(sessionId)
      stream.close()
    }
    await waitForIdle()
    expect(previews().at(-1)).toMatchObject({ name: '' })
    expect(desktop.events.some((e) => e.type === 'tool' && e.name === 'search')).toBe(false)
  })

  it.each(['read', 'write', 'edit'])('%s 超出卡片上限时只保留脱敏目标，不改变原参数', (name) => {
    const content = 'a b '.repeat(65_000)
    const args = { file_path: 'src/test.ts', content, token: 'private-value' }
    expect(stringifyPiToolStartArgs(name, args)).toBe('{"file_path":"src/test.ts"}')
    expect(args.content).toBe(content)
    expect(stringifyPiToolStartArgs(name, { path: 'file', content: 'ok' })).toBe(
      '{"path":"file","content":"ok"}'
    )
  })

  it('编辑前后片段合计超限时仍保留经脱敏的文件名', () => {
    const block = 'line '.repeat(26_000)
    const args = {
      path: 'token=private-value src/file.ts',
      oldText: block,
      newText: block + 'changed'
    }
    expect(stringifyPiToolStartArgs('edit', args)).toBe('{"path":"token=*** src/file.ts"}')
  })
})

function reply(content: string, finish_reason = 'stop', usage?: object) {
  const choices = [{ delta: { content }, finish_reason }]
  return new Response(`data: ${JSON.stringify({ choices, usage })}\n\ndata: [DONE]\n\n`, {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

describe('Pi 普通会话中断与续发', () => {
  const normal = { ...start, persistentMode: false, task: '核对构建日志' }
  const resume = { ...normal, task: '继续', canvasContext: 'unrelated-design-board' }

  it('pins private bot turns to their original chat and rejects stale and busy targets', async () => {
    const workspace = join(desktop.home, 'selected')
    mkdirSync(workspace)
    const botScope = 'path:' + workspace.replace(/\\/g, '/').toLowerCase()
    const remote = { ...normal, workspace, botScope }
    request.mockReset().mockResolvedValueOnce(reply('ok')).mockResolvedValueOnce(reply('global'))
    expect((await service.runHarnessTask({ ...remote, botScope: 'id:missing' })).started).toBe(
      false
    )
    expect((await service.runHarnessTask({ ...remote, task: '/goal resume' })).started).toBe(false)
    expect((await service.runHarnessTask(remote)).started).toBe(true)
    expect((await service.runHarnessTask(remote)).started).toBe(false)
    await waitForIdle()
    expect(loadPiSession(desktop.home, sessionId)?.cwd).toBe(workspace)
    await service.runHarnessTask({ ...remote, sessionId: 'global', botScope: '' })
    await waitForIdle()
    expect(loadPiSession(desktop.home, 'global')?.cwd).toBe(join(desktop.home, 'chat-workspace'))
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('无工程聊天使用单独目录，不继承其他聊天的选中目录，也不将应用数据目录当作工作区', async () => {
    const selected = join(desktop.home, 'selected')
    mkdirSync(selected)
    request.mockReset().mockResolvedValueOnce(reply('first')).mockResolvedValueOnce(reply('next'))
    await service.runHarnessTask({ ...normal, sessionId: 'other', workspace: selected })
    await waitForIdle()
    expect(loadPiSession(desktop.home, 'other')?.cwd).toBe(selected)
    const workspace = join(desktop.home, 'chat-workspace')
    expect(existsSync(workspace)).toBe(false)
    await service.runHarnessTask(normal)
    await waitForIdle()
    expect(existsSync(workspace)).toBe(true)
    expect(loadPiSession(desktop.home, sessionId)?.cwd).toBe(workspace)
    expect((await service.getHarnessStatus()).workspace).toBeUndefined()
  })

  it('首次请求和完整工具轮次都在下一个请求前落盘，重启后能接续原任务', async () => {
    let initial: ReturnType<typeof loadPiSession> | undefined
    let completed: ReturnType<typeof loadPiSession> | undefined
    request
      .mockReset()
      .mockImplementationOnce(async () => {
        initial = loadPiSession(desktop.home, sessionId)
        return goalCall('update', 'checked', '已读取日志')
      })
      .mockImplementationOnce(async () => {
        completed = loadPiSession(desktop.home, sessionId)
        return new Response('bad request', { status: 400 })
      })
    await service.runHarnessTask(normal)
    await waitForIdle()
    expect(initial?.messages.map((m) => m.role)).toEqual(['user'])
    expect(completed?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'toolResult'])
    vi.resetModules()
    service = await import('../src/main/agent/piHarnessService')
    request.mockReset().mockResolvedValueOnce(reply('日志检查完成'))
    await service.runHarnessTask(resume)
    await waitForIdle()
    expect(request).toHaveBeenCalledOnce()
    const body = String(request.mock.calls[0][1]?.body)
    expect(body).toContain(normal.task)
    expect(body).toContain('call_update')
    expect(body).not.toContain(resume.canvasContext)
  })

  it('主进程仅剩无目标续发时从同一界面恢复，保留旧档案但不向模型重放旧画布和待办', async () => {
    savePiSession(desktop.home, {
      sessionId,
      cwd: join(desktop.home, 'chat-workspace'),
      messages: [
        {
          role: 'user',
          content: '继续\n\n[Workspace Canvas & Node Context]\nold-GDD',
          timestamp: 1
        }
      ],
      todos: [{ content: 'old-GDD', status: 'in_progress' }]
    })
    const continuation = { sessionId, task: normal.task, progress: '已找到第 7 行' }
    request
      .mockReset()
      .mockResolvedValueOnce(reply('已确认原因'))
      .mockResolvedValueOnce(reply('已核对结果'))
    await service.runHarnessTask({ ...resume, continuation })
    await waitForIdle()
    await service.runHarnessTask({ ...resume, task: 'continue' })
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(2)
    for (const [, init] of request.mock.calls) {
      const body = String(init?.body)
      expect(body).toContain(normal.task)
      expect(body).toContain(continuation.progress)
      expect(body).not.toContain('old-GDD')
      expect(body).not.toContain(resume.canvasContext)
    }
    expect(String(request.mock.calls[1][1]?.body)).toContain('已确认原因')
    const saved = loadPiSession(desktop.home, sessionId)
    expect(JSON.stringify(saved?.messages[0])).toContain('old-GDD')
    expect(saved?.todos).toEqual([])
  })

  it('找不到目标、跨会话或工作区不匹配时先澄清，不启动模型和工具', async () => {
    request.mockReset()
    await service.runHarnessTask(resume)
    await waitForIdle()
    const old = savePiSession(desktop.home, {
      sessionId,
      cwd: join(desktop.home, 'chat-workspace'),
      messages: [1, 2].map((timestamp) => ({
        role: 'user' as const,
        content: '继续\n\n[Workspace Canvas & Node Context]\nold-GDD',
        timestamp
      })),
      todos: [{ content: '旧画布任务', status: 'in_progress' }]
    })
    await service.runHarnessTask(resume)
    await waitForIdle()
    expect(loadPiSession(desktop.home, sessionId)).toEqual(old)
    await service.runHarnessTask({
      ...resume,
      continuation: { sessionId: 'other', task: normal.task }
    })
    await waitForIdle()
    savePiSession(desktop.home, {
      sessionId,
      cwd: join(desktop.home, 'other'),
      messages: [{ role: 'user', content: 'unrelated', timestamp: 1 }]
    })
    await service.runHarnessTask(resume)
    await waitForIdle()
    expect(request).not.toHaveBeenCalled()
    expect(desktop.events.filter((event) => event.type === 'final')).toHaveLength(4)
    expect(desktop.events.some((event) => event.type === 'tool' && event.name !== 'pi-agent')).toBe(
      false
    )
  })

  it('旧任务的未完成清单不会在新任务的继续请求中触发自动追问', async () => {
    savePiSession(desktop.home, {
      sessionId,
      cwd: join(desktop.home, 'chat-workspace'),
      messages: [
        { role: 'user', content: '设计旧海报', timestamp: 1 },
        { role: 'user', content: normal.task, timestamp: 2 }
      ],
      todos: [{ content: '生成旧海报', status: 'pending' }]
    })
    request
      .mockReset()
      .mockResolvedValueOnce(reply('检查完成'))
      .mockResolvedValueOnce(reply('已停止'))
    await service.runHarnessTask(resume)
    await waitForIdle()
    expect(request).toHaveBeenCalledOnce()
  })
})

describe('Pi 最终回复与事件顺序', () => {
  function notes() {
    return desktop.events.filter((e) => e.type === 'progress_note')
  }

  function expectFinal(text: string) {
    const terminal = desktop.events.filter((e) => e.type === 'final' || e.type === 'done')
    expect(terminal).toMatchObject([
      { type: 'final', text, sessionId, runId: expect.any(String) },
      { type: 'done', sessionId, runId: terminal[0]?.runId }
    ])
  }

  it('同一次请求返回建议，仅在完成事件交给输入框，不写入历史或显示在回复里', async () => {
    const nextPrompt = '哪些日志需要保留？'
    request
      .mockReset()
      .mockResolvedValueOnce(reply('已检查。\n<!--studio-next: ' + nextPrompt + ' -->'))
    await service.runHarnessTask({ ...start, persistentMode: false, suggestNextPrompt: true })
    await waitForIdle()
    expect(request).toHaveBeenCalledOnce()
    expect(String(request.mock.calls[0][1]?.body)).toContain('<!--studio-next:')
    expectFinal('已检查。')
    expect(desktop.events.find((e) => e.type === 'done')).toMatchObject({ nextPrompt })
    const visible = JSON.stringify(desktop.events.filter((e) => e.type !== 'done'))
    expect(visible).not.toMatch(/studio-next|哪些日志/)
    const saved = JSON.stringify(loadPiSession(desktop.home, sessionId)?.messages)
    expect(saved).toContain('已检查。')
    expect(saved).not.toMatch(/studio-next|哪些日志/)
  })

  it('不把工具前的临时建议带入最后一轮，也不向非交互作业注入提示', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(goalCall('update', '进度', '准备中。\n<!--studio-next: 旧建议 -->'))
      .mockResolvedValueOnce(reply('已完成。'))
    const input = { ...start, persistentMode: false, suggestNextPrompt: true }
    await service.runHarnessTask(input)
    await waitForIdle()
    expectFinal('已完成。')
    expect(notes()).toMatchObject([{ text: '准备中。' }])
    expect(JSON.stringify(desktop.events)).not.toMatch(/旧建议|studio-next|nextPrompt/)
    expect(String(request.mock.calls[1][1]?.body)).not.toContain('旧建议')

    const literal = 'Example\n<!--studio-next: text -->'
    request.mockReset().mockResolvedValueOnce(reply(literal))
    const result = await service.runHarnessJobWait(input)
    expect(result.finalText).toBe(literal)
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('<!--studio-next:')
  })

  it('保留中间流和 waiter 全文，定稿仅拼接最后一次回答的截断续写', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(goalCall('update', '进度', '我先核对。'))
      .mockResolvedValueOnce(reply('本次共完成 ', 'length'))
      .mockResolvedValueOnce(reply('3 项。'))
    const wait = await service.runHarnessJobWait({ ...start, persistentMode: false })
    expect(wait).toMatchObject({ ok: true, finalText: '我先核对。本次共完成 3 项。' })
    expect(
      desktop.events
        .filter((e) => e.type === 'assistant')
        .map((e) => e.text)
        .join('')
    ).toBe(wait.finalText)
    expect(notes()).toMatchObject([{ text: '我先核对。', sessionId }])
    expect(desktop.events.indexOf(notes()[0])).toBeLessThan(
      desktop.events.findIndex(
        (e) => e.type === 'tool' && e.name === 'goal_manage' && e.state === 'start'
      )
    )
    expectFinal('本次共完成 3 项。')
  })

  it('自主多轮只保留最后一条需要用户回答的问题', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(reply('我先核对目录。'))
      .mockResolvedValueOnce(reply('要保留原件吗？'))
    await service.runHarnessTask(start)
    await waitForIdle()
    expect(notes()).toMatchObject([{ text: '我先核对目录。' }])
    expect(desktop.events.indexOf(notes()[0])).toBeLessThan(
      desktop.events.findIndex((e) => e.type === 'assistant' && e.text === '要保留原件吗？')
    )
    expectFinal('要保留原件吗？')
  })

  it('只用已保存的目标摘要补充无正文的检查点，完成摘要仅定稿一次', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(goalCall('update', '<think>private update</think>已核对目录'))
      .mockResolvedValueOnce(
        goalCall('complete', '<think>private finish</think>全部完成。', '全部完成。')
      )
    await service.runHarnessTask(start)
    await waitForIdle()
    expect(notes().filter((e) => e.text)).toMatchObject([{ text: '已核对目录' }])
    // The workspace itself can live under /private/var on macOS. Check the hidden payloads.
    expect(JSON.stringify(desktop.events)).not.toMatch(/private update|private finish|<\/?think>/)
    expect(desktop.events.indexOf(notes()[0])).toBeGreaterThan(
      desktop.events.findIndex(
        (e) => e.type === 'tool' && e.name === 'goal_manage' && e.state === 'done'
      )
    )
    expectFinal('全部完成。')
  })

  it('中途取消仅撤回尚未确认的公开增量，不覆盖已经展示的进度', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c
      }
    })
    request.mockResolvedValueOnce(
      new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    )
    await service.runHarnessTask(start)
    try {
      const frame = { choices: [{ delta: { content: '尚未确认' }, finish_reason: null }] }
      controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(frame) + '\n\n'))
      await vi.waitFor(() =>
        expect(desktop.events).toContainEqual(
          expect.objectContaining({ type: 'assistant', text: '尚未确认' })
        )
      )
    } finally {
      service.abortHarnessTask(sessionId)
      controller.close()
    }
    await waitForIdle()
    expect(notes()).toMatchObject([{ text: '已核对目录' }, { text: '' }])
    expect(desktop.events.some((e) => e.type === 'final')).toBe(false)
  })

  it('仅向聊天发送公开文本，隐藏 SDK 思考块、跨分片和跨截断的内联推理', async () => {
    const deltas = [
      { reasoning_content: 'private SDK' },
      { content: '发现 2 < 3。<th' },
      { content: 'ink>private text</thi' },
      { content: 'nk>核对中。' },
      {
        tool_calls: [
          {
            index: 0,
            id: 'update_1',
            type: 'function',
            function: {
              name: 'goal_manage',
              arguments: JSON.stringify({ action: 'update', summary: '核对目录' })
            }
          }
        ]
      }
    ]
    const frames = deltas.map(
      (delta, i) =>
        'data: ' +
        JSON.stringify({
          choices: [{ delta, finish_reason: i === deltas.length - 1 ? 'tool_calls' : null }]
        }) +
        '\n\n'
    )
    request
      .mockReset()
      .mockResolvedValueOnce(
        new Response(frames.join('') + 'data: [DONE]\n\n', {
          headers: { 'Content-Type': 'text/event-stream' }
        })
      )
      .mockResolvedValueOnce(reply('已<thi', 'length'))
      .mockResolvedValueOnce(reply('nk>private continuation</think>完成。'))
    const result = await service.runHarnessJobWait({ ...start, persistentMode: false })
    expect(result.finalText).toBe('发现 2 < 3。核对中。已完成。')
    expect(desktop.events.some((e) => e.type === 'reasoning')).toBe(false)
    expect(JSON.stringify(desktop.events)).not.toMatch(/private |<thi|<\/thi/)
    expect(notes()).toMatchObject([{ text: '发现 2 < 3。核对中。' }])
    expectFinal('已完成。')
  })

  it('工具直接完成时优先交付目标摘要，忽略调用前的说明', async () => {
    request.mockResolvedValueOnce(goalCall('complete', '已核验全部文件。', '即将完成。'))
    await service.runHarnessTask(start)
    await waitForIdle()
    expectFinal('已核验全部文件。')
  })

  it('完成时未提交摘要，不回放早先的 update 进度', async () => {
    request.mockResolvedValueOnce(goalCall('complete'))
    await service.runHarnessTask(start)
    await waitForIdle()
    expectFinal('')
  })

  it('工具结束但没有正文时，不能将历史答案或中间发言当作本轮结果', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(reply('上一轮的答复'))
      .mockResolvedValueOnce(goalCall('pause', '', '检查中。'))
    await service.runHarnessTask({ ...start, persistentMode: false })
    await waitForIdle()
    desktop.events.length = 0
    await service.runHarnessTask(start)
    await waitForIdle()
    expectFinal('')
  })

  it('连续排队的指令各自在 done 之前交付所属轮次的结果', async () => {
    request.mockReset().mockResolvedValueOnce(reply('第一轮'))
    await service.runHarnessTask({ ...start, persistentMode: false })
    await service.runHarnessTask({ ...start, persistentMode: false, task: '/goal status' })
    await waitForIdle()
    const terminal = desktop.events.filter((e) => e.type === 'final' || e.type === 'done')
    expect(terminal.map((e) => e.type)).toEqual(['final', 'done', 'final', 'done'])
    expect(terminal[0]).toMatchObject({ text: '第一轮', runId: terminal[1].runId })
    expect(terminal[2]).toMatchObject({
      text: expect.stringContaining('/goal'),
      runId: terminal[3].runId
    })
    expect(terminal[0].runId).not.toBe(terminal[2].runId)
  })
})

describe('Pi 会话上下文事件', () => {
  function response(usage?: object, model?: string) {
    const choices = [{ delta: { content: 'ok' }, finish_reason: 'stop' }]
    return new Response(`data: ${JSON.stringify({ choices, usage, model })}\n\ndata: [DONE]\n\n`, {
      headers: { 'Content-Type': 'text/event-stream' }
    })
  }

  function contexts() {
    return desktop.events.filter((event) => event.type === 'context')
  }

  it('使用归一化后的目录窗口，缓存只计算一次，换模型后缺失用量时重新估算', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(
        response({
          prompt_tokens: 75_000,
          prompt_tokens_details: { cached_tokens: 20_000, cache_write_tokens: 8_000 },
          completion_tokens: 37
        })
      )
      .mockResolvedValueOnce(response())
    await service.runHarnessTask({ ...start, persistentMode: false, model: 'gpt-5.4-pro' })
    await waitForIdle()
    expect(contexts()).toMatchObject([
      {
        sessionId,
        providerId: start.providerId,
        requestedModelId: 'gpt-5.4-pro',
        modelId: 'gpt-5.4',
        used: 75_037,
        contextWindow: 98_765,
        estimated: false
      }
    ])
    await service.runHarnessTask({ ...start, persistentMode: false, model: 'private' })
    await waitForIdle()
    const latest = contexts().at(-1)!
    expect(latest).toMatchObject({ modelId: 'private', estimated: true })
    expect(latest).not.toHaveProperty('contextWindow')
    expect(latest.used).toBeGreaterThan(0)
    expect(latest.used).toBeLessThan(75_000)
  })

  it('网关返回另一模型时采用实际模型，只报输出用量时标记为估算', async () => {
    request.mockReset().mockResolvedValueOnce(response({ completion_tokens: 7 }, 'small'))
    await service.runHarnessTask({ ...start, persistentMode: false, model: 'private' })
    await waitForIdle()
    const [event] = contexts()
    expect(event).toMatchObject({
      requestedModelId: 'private',
      modelId: 'small',
      contextWindow: 8_192,
      estimated: true
    })
    expect(event.used).toBeGreaterThan(7)
  })

  it('协议失败时忽略错误帧，只报告最终自动回退模型的窗口', async () => {
    const error = (status: number, message: string) =>
      new Response(JSON.stringify({ error: { message } }), {
        status,
        headers: { 'Content-Type': 'application/json' }
      })
    request
      .mockReset()
      .mockResolvedValueOnce(error(400, 'Function tools with reasoning_effort are not supported'))
      .mockResolvedValueOnce(error(404, 'Cannot POST /v1/responses'))
      .mockResolvedValueOnce(response({ prompt_tokens: 555, completion_tokens: 77 }))
    await service.runHarnessTask({ ...start, persistentMode: false, model: 'gpt-5-mini' })
    await waitForIdle()
    expect(contexts()).toMatchObject([
      {
        requestedModelId: 'gpt-5-mini',
        modelId: 'gpt-5.4-mini',
        used: 632,
        contextWindow: 81_920
      }
    ])
  })

  it('/compact 按选中模型的小窗口压缩并立即上报保留消息的估算量', async () => {
    savePiSession(desktop.home, {
      sessionId,
      messages: [1, 2, 3].map((timestamp) => ({
        role: 'user',
        content: 'a'.repeat(20_000),
        timestamp
      }))
    })
    await service.runHarnessTask({ ...start, task: '/compact', model: 'small' })
    await waitForIdle()
    expect(request).not.toHaveBeenCalled()
    expect(loadPiSession(desktop.home, sessionId)?.messages).toHaveLength(1)
    expect(contexts()).toMatchObject([
      {
        requestedModelId: 'small',
        modelId: 'small',
        used: Math.ceil(20_000 / 3.5),
        contextWindow: 8_192,
        estimated: true
      }
    ])
  })
})

function call(...tools: [string, string, object][]) {
  const tool_calls = tools.map(([id, name, args], index) => ({
    index,
    id,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) }
  }))
  const choices = [{ delta: { tool_calls }, finish_reason: 'tool_calls' }]
  return new Response('data: ' + JSON.stringify({ choices }) + '\n\ndata: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' }
  })
}

describe('SSH chat sessions', () => {
  async function createWorkspace(writable = false) {
    const hosts = await import('../src/main/services/sshHosts')
    const ssh = await import('../src/main/services/sshConnection')
    const host = await hosts.saveSshHost({
      alias: 'ci',
      host: 'build.example',
      port: 22,
      username: 'dev',
      auth: 'agent'
    })
    const directory = hosts.bindSshDirectory(host, '/srv/sky', writable)
    const remote = {
      directory,
      root: directory.path,
      writable,
      entries: vi.fn(async () => []),
      isDirectory: vi.fn(async () => false),
      assertRoot: vi.fn(async () => {}),
      read: vi.fn(async (path: string) =>
        path === 'sample.ts' ? 'remote-only-marker' : undefined
      ),
      exec: vi.fn(async () => 'remote result'),
      close: vi.fn()
    }
    const open = vi
      .spyOn(ssh, 'openSshWorkspace')
      .mockResolvedValue(
        remote as unknown as import('../src/main/services/sshWorkspace').SshWorkspace
      )
    const input: HarnessRunInput = {
      ...start,
      task: 'Inspect sample.ts',
      workspace: directory.workspace,
      persistentMode: false
    }
    request.mockReset()
    return { host, hosts, remote, open, input }
  }
  it('accepts steering during SSH setup without restarting or abandoning the original task', async () => {
    const { input, remote, open } = await createWorkspace()
    const gate = Promise.withResolvers<void>()
    open.mockImplementationOnce(async () => {
      await gate.promise
      return remote as unknown as import('../src/main/services/sshWorkspace').SshWorkspace
    })
    request.mockImplementation(async () => reply('confirmed'))
    await service.runHarnessTask(input)
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce())
    try {
      const result = await service.steerHarnessTurn({ sessionId, text: 'also check costs' })
      expect(result.steered).toBe(true)
      expect(request).not.toHaveBeenCalled()
    } finally {
      gate.resolve()
    }
    await waitForIdle()
    const transcript = request.mock.calls.map((args) => String(args[1]?.body)).join('\n')
    expect(transcript).toContain(input.task)
    expect(transcript).toContain('also check costs')
    expect(open).toHaveBeenCalledOnce()
    expect(remote.close).toHaveBeenCalledOnce()
  })
  it('stops a pending SSH connection without invoking a local model or project', async () => {
    const { input, open } = await createWorkspace()
    open.mockImplementationOnce(
      async (_workspace, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
    )
    await service.runHarnessTask(input)
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce())
    service.abortHarnessTask(sessionId)
    await waitForIdle()
    expect(request).not.toHaveBeenCalled()
    expect(desktop.events.at(-1)).toMatchObject({ type: 'done', aborted: true })
  })
  it('keeps native tools, prompt, history and approvals scoped to the selected directory', async () => {
    const { open, input, remote } = await createWorkspace()
    request
      .mockResolvedValueOnce(call(['test', 'read', { path: 'sample.ts' }]))
      .mockResolvedValueOnce(reply('read'))
    expect(
      (
        await service.runHarnessTask({
          ...input,
          canvasContext: 'local-canvas-secret',
          swarm: true
        })
      ).started
    ).toBe(true)
    await waitForIdle()
    expect(open).toHaveBeenCalledOnce()
    expect(remote.close).toHaveBeenCalledOnce()
    const body = JSON.parse(String(request.mock.calls[0][1]?.body))
    const tools = body.tools.map((t: { function: { name: string } }) => t.function.name)
    expect(tools).toContain('read')
    expect(tools).toContain('search')
    expect(
      tools.filter(
        (t: string) =>
          ![
            'read',
            'search',
            'todo_write',
            'goal_manage',
            'ask_user',
            'create_agent_workflow'
          ].includes(t)
      )
    ).toEqual([])
    expect(JSON.stringify(body)).toContain('/srv/sky')
    expect(JSON.stringify(body)).not.toContain('local-canvas-secret')
    expect(String(request.mock.calls[1][1]?.body)).toContain('remote-only-marker')
    expect(service.getSessionSkills(input.workspace)).toEqual([])
    expect(
      (
        await service.openHarnessFile({
          workspace: input.workspace,
          path: 'sample.ts',
          mode: 'read'
        })
      ).ok
    ).toBe(false)
  })
  it('rechecks the server after queueing and never runs on a fallback project', async () => {
    const { hosts, open, input, host } = await createWorkspace()
    open.mockRejectedValueOnce(new Error('SSH connection unavailable'))
    await service.runHarnessTask(input)
    await waitForIdle()
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'error', message: 'SSH connection unavailable' })
    )
    hosts.removeSshHost(host.id)
    for (const workspace of [input.workspace, 'ssh://unregistered', ' ssh:invalid']) {
      expect((await service.runHarnessTask({ ...input, workspace })).started).toBe(false)
    }
    expect(request).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledOnce()
  })
  it.each([0, 1])(
    'requires explicit approval for a shell even with unrestricted local permissions (%i)',
    async (choice) => {
      const { input, remote } = await createWorkspace(true)
      request
        .mockResolvedValueOnce(call(['shell', 'bash', { command: 'pwd' }]))
        .mockResolvedValueOnce(reply('ok'))
      await service.runHarnessTask({ ...input, sandboxMode: 'danger-full-access' })
      await vi.waitFor(() => expect(desktop.questions).toHaveLength(1))
      const q = desktop.questions[0]
      expect(q.sshApproval).toBe(true)
      expect(q.question).toContain('ci · /srv/sky')
      expect(q.hint).toContain('pwd')
      expect(remote.exec).not.toHaveBeenCalled()
      service.handleAskUserResponse({ requestId: q.requestId, answer: q.options![choice] })
      await waitForIdle()
      expect(remote.exec).toHaveBeenCalledTimes(choice)
    }
  )
  it.each(['manual', 'workflow'])(
    'routes %s Codex reads via the bound remote adapter',
    async (kind) => {
      const { input, remote } = await createWorkspace()
      const transport = await import('../src/main/agent/externalTransport')
      vi.spyOn(transport, 'hasAgent').mockResolvedValue(true)
      const run = vi
        .spyOn(transport, 'runExternal')
        .mockResolvedValueOnce({
          text: JSON.stringify({ actions: [{ op: 'read', path: 'sample.ts' }] })
        })
        .mockResolvedValue({ text: JSON.stringify({ answer: 'remote result' }) })
      const task: HarnessRunInput =
        kind === 'manual'
          ? { ...input, projectAgent: 'codex', task: '@Codex Inspect sample.ts' }
          : {
              ...input,
              agentWorkflow: createAgentWorkflow({
                title: 'Inspect',
                nodes: [
                  {
                    title: 'Read',
                    task: 'Inspect sample.ts',
                    agent: 'codex',
                    permission: 'read-only'
                  }
                ]
              })!
            }
      expect((await service.runHarnessTask(task)).started).toBe(true)
      await waitForIdle()
      expect(remote.read).toHaveBeenCalled()
      expect(run.mock.calls.at(-1)?.[0].prompt).toContain('remote-only-marker')
      expect(remote.close).toHaveBeenCalledOnce()
      expect(request).not.toHaveBeenCalled()
    }
  )
})

describe('Pi session worktrees', () => {
  it('isolates queued tool writes, reuses the checkout on resume and keeps the original project identity', async () => {
    const { git } = await import('../src/main/services/sessionWorktreeGit')
    const { sessionWorktrees } = await import('../src/main/services/sessionWorktreeService')
    const workspace = join(desktop.home, 'project')
    mkdirSync(workspace)
    await git(workspace, ['init', '--quiet'])
    const sourceFile = join(workspace, 'notes.txt')
    const input = { ...start, workspace, persistentMode: false }
    const identity = { workspace, sessionId }
    request
      .mockReset()
      .mockResolvedValueOnce(call(['write', 'write', { path: sourceFile, content: 'original' }]))
      .mockResolvedValueOnce(reply('ok'))
      .mockResolvedValueOnce(
        call([
          'edit',
          'edit',
          {
            path: 'notes.txt',
            oldText: 'original',
            newText: 'updated'
          }
        ])
      )
      .mockResolvedValueOnce(reply('updated'))
    await service.runHarnessTask(input)
    await service.runHarnessTask({ ...input, task: 'Update notes' })
    expect(service.isHarnessSessionBusy(sessionId)).toBe(true)
    await waitForIdle()
    expect(service.isHarnessSessionBusy(sessionId)).toBe(false)
    const state = await sessionWorktrees().run({ ...identity, action: 'status' })
    expect(desktop.events.filter((event) => event.type === 'error')).toEqual([])
    expect(state.status).toBe('isolated')
    expect(existsSync(sourceFile)).toBe(false)
    expect(readFileSync(join(state.workspace, 'notes.txt'), 'utf8')).toBe('updated')
    expect(loadPiSession(desktop.home, sessionId)?.cwd).toBe(workspace)
    expect(desktop.questions).toHaveLength(0)

    request.mockResolvedValueOnce(goalCall('pause', 'Paused'))
    await service.runHarnessTask({ ...start, workspace })
    await waitForIdle()
    const saved = loadPiSession(desktop.home, sessionId)
    expect(saved?.goal?.resumeOptions?.workspace).toBe(workspace)
    vi.resetModules()
    service = await import('../src/main/agent/piHarnessService')
    request.mockResolvedValueOnce(goalCall('complete', 'Done'))
    expect((await service.controlHarnessGoal({ sessionId, action: 'resume' })).ok).toBe(true)
    await waitForIdle()
    const prompt = JSON.parse(String(request.mock.lastCall?.[1]?.body)).messages[0].content
    expect(prompt).toContain(state.workspace)
    expect(loadPiSession(desktop.home, sessionId)?.goal?.phase).toBe('completed')
  })

  it('rejects deleted project roots instead of continuing in the previously selected directory', async () => {
    const workspace = join(desktop.home, 'missing')
    await service.runHarnessTask({ ...start, workspace })
    await waitForIdle()
    expect(desktop.events.some((event) => event.type === 'error')).toBe(true)
    expect(request).not.toHaveBeenCalled()
    expect(service.isHarnessSessionBusy(sessionId)).toBe(false)
    expect(existsSync(workspace)).toBe(false)
  })
})

describe('Pi workflow drafts', () => {
  const input = {
    ...start,
    persistentMode: false,
    task: '创建一个工作流，先用最多 6 个子代理并行检查，再写报告'
  }
  const name = 'create_agent_workflow'
  const draft = {
    title: '评估报告',
    nodes: [
      { title: '检查', task: '列出问题', swarm: true, maxSubagents: 6 },
      { title: '报告', task: '整理问题并输出报告', agent: 'codex', model: 'review-model' }
    ]
  }
  const plans = () => desktop.events.filter((event) => event.type === 'workflow-plan')

  it('keeps an explicitly selected skill on Codex steps even if the planner paraphrases the task', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(call(['plan', name, draft]))
      .mockResolvedValueOnce(reply('Draft ready.'))
    await service.runHarnessTask({
      ...input,
      workspace: desktop.home,
      task: '请创建工作流，使用工作流「游戏数值与关卡分析」（game-analysis）：示例可读取画布\u00a0分析本工程'
    })
    await waitForIdle()
    const [first, second] = plans()[0].workflow.nodes
    expect(first.task).toBe(draft.nodes[0].task)
    expect(second.task).toBe(
      '使用工作流「游戏数值与关卡分析」（game-analysis）\n' + draft.nodes[1].task
    )
  })

  it('lets the model choose a draft from ordinary chat and preserves the requested review', async () => {
    const task = '先梳理背包的边界条件，等我确认后让 Codex 补测试，最后汇总测试结果'
    const nodes = [
      { title: '梳理', task: '列出背包的边界条件', review: true },
      { title: '测试', task: '根据已确认的边界条件补测试', agent: 'codex' },
      { title: '报告', task: '汇总测试结果' }
    ]
    const file = join(desktop.home, 'premature.txt')
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(
          ['before', 'write', { path: file, content: 'before' }],
          ['plan', name, { title: '背包验收', nodes }],
          ['after', 'write', { path: file, content: 'after' }]
        )
      )
      .mockResolvedValueOnce(reply('草稿可编辑，尚未启动。'))
    await service.runHarnessTask({ ...input, task, workspace: desktop.home })
    await waitForIdle()

    const body = JSON.parse(String(request.mock.calls[0][1]?.body))
    expect(body.messages[0].content).toContain('No command, keyword or agent name is required')
    expect(body.messages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: expect.stringContaining(task) }]
    })
    const planner = body.tools.find(
      (tool: { function: { name: string } }) => tool.function.name === name
    ).function
    expect(planner.description).toContain('Infer the need from natural language')
    expect(planner.parameters.properties.nodes.items.properties.review.type).toBe('boolean')
    expect(plans()).toMatchObject([
      {
        sessionId,
        workflow: {
          status: 'draft',
          nodes: nodes.map((node) => ({ agent: 'pi', ...node, status: 'pending' }))
        }
      }
    ])
    expect(existsSync(file)).toBe(false)
    expect(desktop.events.some((event) => event.type === 'workflow-state')).toBe(false)
    expect(request).toHaveBeenCalledTimes(2)
    expect(String(request.mock.calls[1][1]?.body)).toContain('Only draft the workflow')
    expect(String(request.mock.calls[1][1]?.body)).toContain('wait for them to start it')
  })

  it('can answer a workflow question directly without a separate classification request', async () => {
    request.mockReset().mockResolvedValueOnce(reply('可以逐步设置审核。'))
    await service.runHarnessTask({ ...input, task: '工作流里怎么设置人工审核？' })
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(1)
    expect(plans()).toHaveLength(0)
  })

  it('withholds the planner when chat protects an existing workflow card', async () => {
    request.mockReset().mockResolvedValueOnce(reply('ok'))
    await service.runHarnessTask({ ...input, suppressWorkflowDraft: true })
    await waitForIdle()
    expect(String(request.mock.calls[0][1]?.body)).not.toContain(name)
    expect(plans()).toHaveLength(0)
  })

  it('emits one editable plan per user request, with no automatic step execution', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(call(['one', name, draft], ['two', name, draft]))
      .mockResolvedValueOnce(call(['again', name, draft]))
      .mockResolvedValueOnce(reply('草稿已就绪'))
    await service.runHarnessTask(input)
    await waitForIdle()
    const body = JSON.parse(String(request.mock.calls[0][1]?.body))
    const planner = body.tools.find(
      (tool: { function: { name: string } }) => tool.function.name === name
    )
    expect(planner.function.parameters.properties.nodes.items.properties).toMatchObject({
      swarm: { type: 'boolean' },
      maxSubagents: { type: 'integer', minimum: 1 }
    })
    expect(body.messages[0].content).toContain(name)
    expect(plans()).toMatchObject([
      {
        sessionId,
        runId: desktop.events.find((e) => e.type === 'done')?.runId,
        workflow: {
          status: 'draft',
          title: draft.title,
          nodes: [
            { ...draft.nodes[0], agent: 'pi', status: 'pending' },
            { ...draft.nodes[1], status: 'pending' }
          ]
        }
      }
    ])
    expect(request).toHaveBeenCalledTimes(3)
    expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(1)
    expect(
      desktop.events.filter((e) => e.type === 'tool' && e.name === name && e.state === 'done')
    ).toHaveLength(1)

    request.mockResolvedValueOnce(call(['new', name, draft])).mockResolvedValueOnce(reply('新草稿'))
    await service.runHarnessTask(input)
    await waitForIdle()
    expect(plans()).toHaveLength(2)
    expect(plans()[0].runId).not.toBe(plans()[1].runId)
  })

  it('allows a corrected draft after rejecting an invalid task', async () => {
    const invalid = { title: 'bad', nodes: [{ title: 'step', task: '   ' }] }
    request
      .mockReset()
      .mockResolvedValueOnce(call(['bad', name, invalid]))
      .mockResolvedValueOnce(call(['ok', name, draft]))
      .mockResolvedValueOnce(reply('ok'))
    await service.runHarnessTask(input)
    await waitForIdle()
    expect(plans()).toMatchObject([{ workflow: { title: draft.title } }])
  })

  it('omits the tool and its instructions in jobs and anonymous chat', async () => {
    request.mockReset().mockImplementation(async () => reply('ok'))
    await service.runHarnessJobWait(input)
    await service.runHarnessTask({ ...input, sessionId: undefined })
    await waitForIdle()
    await service.notifyHarnessCanvasEvent({
      kind: 'workflow_finished',
      title: 'Canvas finished',
      autoTrigger: true,
      sessionId
    })
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    for (const [, init] of request.mock.calls) expect(String(init?.body)).not.toContain(name)
    expect(plans()).toHaveLength(0)
  })

  it('keeps the workflow planner out of scheduled follow-ups', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      request
        .mockReset()
        .mockResolvedValueOnce(
          call([
            'later',
            'schedule_manage',
            {
              action: 'create',
              prompt: 'inspect the report',
              afterSeconds: 60
            }
          ])
        )
        .mockResolvedValueOnce(reply('scheduled'))
        .mockResolvedValueOnce(reply('checked'))
      await service.runHarnessTask({ ...input, task: 'schedule a check' })
      await waitForIdle()
      await vi.advanceTimersByTimeAsync(60_000)
      await waitForIdle()
      expect(request).toHaveBeenCalledTimes(3)
      expect(String(request.mock.calls[0][1]?.body)).toContain(name)
      const body = String(request.mock.lastCall?.[1]?.body)
      expect(body).toContain('Scheduled Task Triggered')
      expect(body).not.toContain(name)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Pi workflow execution', () => {
  function input(swarm?: { swarm: true; maxSubagents?: number }) {
    const agentWorkflow = createAgentWorkflow({
      title: 'Release checklist',
      nodes: [
        { title: 'Inventory', task: 'List outstanding items', ...swarm },
        { title: 'Review', task: 'Review the item list', model: 'private' },
        { title: 'Summary', task: 'Report the review' }
      ]
    })!
    return {
      ...start,
      persistentMode: false,
      workspace: desktop.home,
      task: 'Start the workflow',
      agentWorkflow
    }
  }
  const states = () =>
    desktop.events.flatMap((event) => (event.type === 'workflow-state' ? [event.workflow] : []))

  const spawn = (count: number) =>
    call(
      ...Array.from({ length: count }, (_, i): [string, string, object] => [
        'worker-' + i,
        'spawn_subagent',
        { prompt: 'Inspect module ' + i }
      ])
    )

  it.each([
    { policy: 'automatic', config: {}, running: 5 },
    { policy: 'limited to two', config: { maxSubagents: 2 }, running: 2 }
  ])(
    'runs a node swarm ($policy) and isolates child and subsequent step tools',
    async ({ config, running }) => {
      const gate = Promise.withResolvers<void>()
      request.mockReset().mockResolvedValueOnce(spawn(5))
      for (let i = 0; i < 5; i++) {
        request.mockImplementationOnce(async () => {
          await gate.promise
          return reply('Report ' + i)
        })
      }
      request
        .mockResolvedValueOnce(reply('Inventory result'))
        .mockResolvedValueOnce(reply('Review result'))
        .mockResolvedValueOnce(reply('Summary result'))
      try {
        expect((await service.runHarnessTask(input({ swarm: true, ...config }))).started).toBe(true)
        // Hold every child request open so this measures real concurrency, not just final totals.
        await vi.waitFor(
          () => expect(request.mock.calls.length).toBeGreaterThanOrEqual(1 + running),
          { timeout: 5000 }
        )
        expect(request).toHaveBeenCalledTimes(1 + running)
        const node = states().at(-1)!.nodes[0]
        expect(node).toMatchObject({ status: 'running', swarm: true, ...config })
        const workers = node.workers ?? []
        expect(new Set(workers.map((worker) => worker.id)).size).toBe(5)
        expect(workers.map((worker) => worker.title).sort()).toEqual(
          Array.from({ length: 5 }, (_, i) => 'Inspect module ' + i)
        )
        expect(workers.filter((worker) => worker.status === 'running')).toHaveLength(running)
        expect(workers.filter((worker) => worker.status === 'queued')).toHaveLength(5 - running)
      } finally {
        gate.resolve()
      }
      await waitForIdle()
      const bodies = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
      expect(bodies).toHaveLength(9)
      const tools = bodies.map((body) =>
        body.tools.map((t: { function: { name: string } }) => t.function.name)
      )
      expect(tools[0]).toContain('spawn_subagent')
      for (const names of [...tools.slice(1, 6), ...tools.slice(7)]) {
        expect(names).not.toContain('spawn_subagent')
        expect(names).not.toContain('create_agent_workflow')
      }
      for (let i = 0; i < 5; i++)
        expect(JSON.stringify(bodies[6].messages)).toContain('Report ' + i)
      for (const workflow of states()) {
        const workers = workflow.nodes[0].workers ?? []
        expect(workers.filter((worker) => worker.status === 'running').length).toBeLessThanOrEqual(
          running
        )
      }
      const end = states().at(-1)!
      expect(end.status).toBe('completed')
      expect(end.nodes[0].workers?.map((worker) => worker.status)).toEqual(
        Array(5).fill('completed')
      )
      expect(end.nodes[1].workers ?? []).toHaveLength(0)
      expect(desktop.events.some((event) => event.type === 'subagent')).toBe(false)
    }
  )

  it('keeps workers from the final workflow step out of ordinary chat follow-ups', async () => {
    const run = input({ swarm: true })
    run.agentWorkflow.nodes = run.agentWorkflow.nodes.slice(0, 1)
    request
      .mockReset()
      .mockResolvedValueOnce(spawn(1))
      .mockResolvedValueOnce(reply('Worker result'))
      .mockResolvedValueOnce(reply('Inventory result'))
    expect((await service.runHarnessTask(run)).started).toBe(true)
    await waitForIdle()
    const worker = states().at(-1)!.nodes[0].workers![0]
    expect(worker.status).toBe('completed')
    const follow = await service.runHarnessTask({
      ...start,
      workspace: run.workspace,
      persistentMode: false,
      swarm: true,
      swarmFollowUp: worker.id
    })
    expect(follow.started).toBe(false)
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('stops queued swarm workers without starting them when the active worker is cancelled', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(spawn(3))
      .mockResolvedValueOnce(call(['review', 'bash', { command: 'echo test', cwd: process.cwd() }]))
    const run = input({ swarm: true, maxSubagents: 1 })
    expect((await service.runHarnessTask({ ...run, sandboxMode: 'workspace-write' })).started).toBe(
      true
    )
    await vi.waitFor(
      () =>
        expect(desktop.events).toContainEqual(
          expect.objectContaining({ callId: 'review', sessionId, toolName: 'bash' })
        ),
      { timeout: 5000 }
    )
    const workers = states().at(-1)!.nodes[0].workers ?? []
    expect(workers.filter((worker) => worker.status === 'queued')).toHaveLength(2)
    expect(workers.find((worker) => worker.status === 'running')?.activity).toBe('bash')
    service.abortHarnessTask(sessionId)
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(2)
    const end = states().at(-1)!
    expect(end.status).toBe('stopped')
    expect(end.nodes[0].workers?.map((worker) => worker.status)).toEqual(Array(3).fill('stopped'))
    expect(end.nodes[1]).toMatchObject({ status: 'pending', attempt: 0 })
    expect(desktop.events.filter((event) => event.type === 'done')).toMatchObject([
      { aborted: true }
    ])
  })

  it('rejects non-Craft execution, background jobs and caller-supplied step markers', async () => {
    const run = input()
    const workflowNode = {
      workflowId: run.agentWorkflow.id,
      nodeId: run.agentWorkflow.nodes[0].id,
      attempt: 1
    }
    for (const mode of ['ask', 'plan'] as const) {
      expect((await service.runHarnessTask({ ...run, mode })).started).toBe(false)
    }
    expect((await service.runHarnessTask({ ...start, workflowNode })).started).toBe(false)
    expect((await service.runHarnessJobWait(run)).ok).toBe(false)
    expect((await service.runHarnessJobWait({ ...start, workflowNode })).ok).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('passes results through Pi steps in order, honors per-step models and ends the chat run once', async () => {
    const run = input()
    request
      .mockReset()
      .mockResolvedValueOnce(reply('Inventory result'))
      .mockResolvedValueOnce(reply('Review result'))
      .mockResolvedValueOnce(reply('Summary result'))
    expect((await service.runHarnessTask(run)).started).toBe(true)
    await waitForIdle()
    const bodies = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies.map((body) => body.model)).toEqual(['gpt-4o', 'private', 'gpt-4o'])
    for (const [index, body] of bodies.entries()) {
      const text = JSON.stringify(body.messages)
      expect(text).toContain(run.agentWorkflow.nodes[index].task)
      expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).not.toContain(
        'create_agent_workflow'
      )
    }
    expect(JSON.stringify(bodies[1].messages)).toContain('Inventory result')
    expect(JSON.stringify(bodies[2].messages)).toContain('Review result')
    expect(states().at(-1)).toMatchObject({
      id: run.agentWorkflow.id,
      status: 'completed',
      nodes: [
        { status: 'completed', result: 'Inventory result' },
        { status: 'completed', result: 'Review result' },
        { status: 'completed', result: 'Summary result' }
      ]
    })
    expect(desktop.events.filter((e) => e.type === 'done')).toMatchObject([{ sessionId }])
  })

  it('edits only pending steps, pauses after the current step and resumes without repeating it', async () => {
    const run = input()
    const [first, second] = run.agentWorkflow.nodes
    const target = { sessionId, workflowId: run.agentWorkflow.id }
    const edit = {
      ...target,
      action: 'edit' as const,
      patch: { task: 'Check only release blockers' }
    }
    request
      .mockReset()
      .mockResolvedValueOnce(reply('Inventory result'))
      .mockResolvedValueOnce(reply('Review result'))
      .mockResolvedValueOnce(reply('Summary result'))
    expect((await service.runHarnessTask(run)).started).toBe(true)
    expect(service.controlAgentWorkflow({ ...edit, nodeId: first.id })).toBe(false)
    expect(service.controlAgentWorkflow({ ...edit, nodeId: second.id })).toBe(true)
    expect(service.controlAgentWorkflow({ ...target, action: 'pause' })).toBe(true)
    expect(states().at(-1)?.status).toBe('pausing')
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(1)
    const paused = states().at(-1)!
    expect(paused.status).toBe('paused')
    expect(paused.nodes[0].result).toBe('Inventory result')
    expect(paused.nodes[1]).toMatchObject({ ...edit.patch, status: 'pending', attempt: 0 })

    expect((await service.runHarnessTask({ ...run, agentWorkflow: paused })).started).toBe(true)
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    const review = String(request.mock.calls[1][1]?.body)
    expect(review).toContain(edit.patch.task)
    expect(review).toContain('Inventory result')
    expect(states().at(-1)?.status).toBe('completed')
    expect(
      states()
        .at(-1)
        ?.nodes.map((node) => node.attempt)
    ).toEqual([1, 1, 1])
    expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(2)
  })

  it('preserves completed results and does not run later steps after a failure', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(reply('Inventory result'))
      .mockResolvedValueOnce(new Response('bad request', { status: 400 }))
    expect((await service.runHarnessTask(input())).started).toBe(true)
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(2)
    expect(states().at(-1)).toMatchObject({
      status: 'failed',
      nodes: [
        { status: 'completed', result: 'Inventory result' },
        { status: 'failed', error: expect.any(String) },
        { status: 'pending', attempt: 0 }
      ]
    })
  })
})

describe('Pi native swarm', () => {
  const swarm = { ...start, persistentMode: false, swarm: true }
  const trees = () => desktop.events.filter((event) => event.type === 'subagent')

  it('runs independent agents concurrently with isolated contexts and no recursive delegation', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(
          ['a', 'spawn_subagent', { prompt: 'inspect-one' }],
          ['b', 'spawn_subagent', { prompt: 'inspect-two' }]
        )
      )
      .mockResolvedValueOnce(reply('first'))
      .mockResolvedValueOnce(reply('second'))
      .mockResolvedValueOnce(reply('summary'))
    await service.runHarnessTask(swarm)
    await waitForIdle()
    const bodies = request.mock.calls.map(([, options]) => String(options?.body))
    expect(bodies[0]).toContain('spawn_subagent')
    expect(bodies[0]).toContain('parallel collaboration')
    expect(bodies).toHaveLength(4)
    for (const body of bodies.slice(1, 3)) {
      expect(body).not.toContain('spawn_subagent')
      expect(body).not.toContain('create_agent_workflow')
      expect(body).not.toContain(swarm.task)
      expect(body.match(/inspect-(one|two)/g)).toHaveLength(1)
    }
    expect(
      trees().some(
        ({ subagents }) =>
          subagents.length === 2 && subagents.every((sub) => sub.status === 'running')
      )
    ).toBe(true)
    expect(trees().at(-1)?.subagents).toMatchObject([
      { status: 'completed', anchorCallId: 'a', startedAt: expect.any(Number) },
      { status: 'completed', anchorCallId: 'b', startedAt: expect.any(Number) }
    ])
    request.mockResolvedValueOnce(reply('new round'))
    await service.runHarnessTask({ ...swarm, swarm: false })
    await waitForIdle()
    expect(trees().at(-1)?.subagents).toEqual([])
  })

  it('reuses a child context for a follow-up but resets its visible tool state and description', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(['a', 'spawn_subagent', { role: 'reviewer', prompt: 'first-task' }])
      )
      .mockResolvedValueOnce(call(['child', 'search', { query: 'none' }]))
      .mockResolvedValueOnce(reply('first-result'))
      .mockImplementationOnce(async () =>
        call([
          'b',
          'spawn_subagent',
          {
            prompt: 'next-task',
            subagentSessionId: trees().at(-1)?.subagents[0].sessionId
          }
        ])
      )
      .mockResolvedValueOnce(reply('second-result'))
      .mockResolvedValueOnce(reply('summary'))
    await service.runHarnessTask({ ...swarm, workspace: desktop.home })
    await waitForIdle()
    expect(trees().some(({ subagents }) => subagents[0]?.activeTool === 'search')).toBe(true)
    expect(trees().at(-1)?.subagents).toMatchObject([
      {
        role: 'reviewer',
        description: 'next-task',
        status: 'completed',
        anchorCallId: 'b',
        toolCount: 0
      }
    ])
    expect(String(request.mock.calls[4][1]?.body)).toContain('first-result')
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'tool', parentId: 'a', name: 'search' })
    )
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'tool', id: 'b', output: 'second-result' })
    )
  })

  it('marks a terminal provider failure on the child and allows a parent response', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(call(['a', 'spawn_subagent', { prompt: 'check' }]))
      .mockResolvedValueOnce(new Response('bad request', { status: 400 }))
      .mockResolvedValueOnce(reply('handled'))
    await service.runHarnessTask(swarm)
    await waitForIdle()
    expect(trees().at(-1)?.subagents).toMatchObject([{ status: 'error' }])
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'final', text: 'handled' })
    )
  })

  it('keeps a retrying child running until its final successful response', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(call(['a', 'spawn_subagent', { prompt: 'check' }]))
      .mockResolvedValueOnce(new Response('context_length_exceeded', { status: 400 }))
      .mockResolvedValueOnce(reply('recovered'))
      .mockResolvedValueOnce(reply('finished'))
    await service.runHarnessTask(swarm)
    await waitForIdle()
    expect(trees().map(({ subagents }) => subagents[0].status)).toEqual(['running', 'completed'])
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'tool', id: 'a', output: 'recovered' })
    )
  })

  it('continues only a selected completed member in its original workspace with refreshed model and access', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(['a', 'spawn_subagent', { prompt: 'first-brief', role: 'reviewer' }])
      )
      .mockResolvedValueOnce(reply('first-answer'))
      .mockResolvedValueOnce(reply('parent-answer'))
    await service.runHarnessTask({ ...swarm, sandboxMode: 'danger-full-access' })
    await waitForIdle()
    const id = trees().at(-1)!.subagents[0].sessionId
    const follow = {
      ...swarm,
      task: '继续',
      swarmFollowUp: id,
      model: 'private',
      sandboxMode: 'workspace-write' as const
    }
    for (const options of [
      { sessionId: 'other' },
      { workspace: desktop.home },
      { swarm: false },
      { persistentMode: true },
      { swarmFollowUp: 'missing' }
    ]) {
      expect((await service.runHarnessTask({ ...follow, ...options })).started).toBe(false)
    }
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(['b', 'spawn_subagent', { prompt: 'second-brief', subagentSessionId: id }])
      )
      .mockResolvedValueOnce(reply('second-answer'))
      .mockResolvedValueOnce(reply('done'))
    expect((await service.runHarnessTask(follow)).started).toBe(true)
    await waitForIdle()
    expect(String(request.mock.calls[0][1]?.body)).toContain(
      'explicitly selected an existing subagent'
    )
    const body = String(request.mock.calls[1][1]?.body)
    expect(body).toContain('first-brief')
    expect(body).toContain('first-answer')
    expect(body).toContain('second-brief')
    expect(body).toContain('Restricted Workspace Mode')
    expect(body).not.toContain('parent-answer')
    expect(JSON.parse(body).model).toBe('private')
    expect(trees().at(-1)?.subagents).toMatchObject([
      {
        sessionId: id,
        role: 'reviewer',
        description: 'second-brief',
        anchorCallId: 'b',
        status: 'completed'
      }
    ])
    request.mockResolvedValueOnce(reply('unrelated'))
    await service.runHarnessTask({ ...swarm, swarm: false })
    await waitForIdle()
    expect((await service.runHarnessTask(follow)).started).toBe(false)
  })

  it('keeps persistent runs single-agent even when given a stale swarm flag', async () => {
    request.mockReset().mockResolvedValueOnce(goalCall('complete', 'ok'))
    await service.runHarnessTask({ ...start, swarm: true })
    await waitForIdle()
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('spawn_subagent')
  })

  it('uses the current sandbox policy and marks children stopped when cancelling during approval', async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(call(['a', 'spawn_subagent', { prompt: 'check' }]))
      .mockImplementationOnce(async () => {
        service.setHarnessSandboxMode({ sessionId, sandboxMode: 'workspace-write' })
        return call(['review', 'bash', { command: 'echo test', cwd: process.cwd() }])
      })
    await service.runHarnessTask({
      ...swarm,
      workspace: desktop.home,
      sandboxMode: 'danger-full-access'
    })
    await vi.waitFor(() =>
      expect(desktop.events).toContainEqual(
        expect.objectContaining({ callId: 'review', sessionId, toolName: 'bash' })
      )
    )
    const target = { subagentSessionId: trees().at(-1)!.subagents[0].sessionId, text: 'focus' }
    expect((await service.steerHarnessTurn({ ...target, sessionId: 'other' })).steered).toBe(false)
    expect((await service.steerHarnessTurn({ ...target, sessionId })).steered).toBe(true)
    service.abortHarnessTask(sessionId)
    await waitForIdle()
    expect(trees().at(-1)?.subagents).toMatchObject([{ status: 'stopped', activeTool: undefined }])
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each(['plan', 'ask'] as const)('ignores the flag in %s mode', async (mode) => {
    request.mockReset().mockResolvedValueOnce(reply('ok'))
    await service.runHarnessTask({ ...swarm, mode })
    await waitForIdle()
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('spawn_subagent')
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('create_agent_workflow')
  })
})

describe('Explicit agent delegation', () => {
  it('keeps the default interactive Pi toolset single-agent', async () => {
    request.mockReset().mockResolvedValueOnce(reply('ok'))
    expect((await service.runHarnessTask({ ...start, persistentMode: false })).started).toBe(true)
    await waitForIdle()
    const body = String(request.mock.calls[0][1]?.body)
    expect(body).toContain('single-agent mode')
    expect(body).toContain('todo_write')
    expect(body).not.toContain('spawn_subagent')
  })
  const single: HarnessRunInput['agents'] = { mode: 'single', members: [{ id: 'codex' }] }
  const plan: HarnessRunInput['agents'] = {
    mode: 'multi-rsi',
    members: [{ id: 'codex' }, { id: 'claude' }]
  }
  const config = {
    ...defaultRsiConfig(),
    learn: false,
    evolve: false,
    maxRounds: 1,
    maxTokens: 10000
  }
  const input = (): HarnessRunInput => ({
    task: 'local assignment',
    sessionId,
    workspace: join(desktop.home, 'project'),
    mode: 'craft',
    agents: single
  })
  beforeEach(() => mkdirSync(join(desktop.home, 'project')))

  async function fake() {
    const transport = await import('../src/main/agent/externalTransport')
    vi.spyOn(transport, 'hasAgent').mockResolvedValue(true)
    return vi
      .spyOn(transport, 'runExternal')
      .mockResolvedValue({ text: JSON.stringify({ answer: 'delegated' }) })
  }
  it.each(['manual', 'delegated', 'workflow'])(
    'steers a running %s request without queuing another task',
    async (kind) => {
      const transport = await fake()
      writeFileSync(join(desktop.home, 'project', 'notes.txt'), 'confirmed evidence')
      const task =
        kind === 'manual'
          ? projectTurn('inspect notes.txt')
          : kind === 'workflow'
            ? {
                ...start,
                persistentMode: false,
                task: 'Start the workflow',
                workspace: join(desktop.home, 'project'),
                agentWorkflow: createAgentWorkflow({
                  title: 'Test',
                  nodes: [
                    {
                      title: 'First',
                      task: 'inspect notes.txt',
                      agent: 'codex',
                      permission: 'read-only'
                    },
                    {
                      title: 'Second',
                      task: 'use the handoff',
                      agent: 'codex',
                      permission: 'read-only'
                    }
                  ]
                })!
              }
            : input()
      let resolve!: () => void
      const pending = new Promise<void>((r) => {
        resolve = r
      })
      transport
        .mockResolvedValueOnce({
          text: JSON.stringify({ actions: [{ op: 'read', path: 'notes.txt' }] })
        })
        .mockImplementationOnce(async () => {
          await pending
          return {
            text: JSON.stringify({
              answer: 'outdated draft',
              actions: [{ op: 'write', path: 'stale.txt', content: 'never' }]
            })
          }
        })
        .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'updated result' }) })
      expect((await service.runHarnessTask(task)).started).toBe(true)
      try {
        await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2))
        for (const target of [
          { sessionId: 'another-session' },
          { sessionId, runId: 'old-run' },
          { sessionId, subagentSessionId: 'missing' }
        ]) {
          expect((await service.steerHarnessTurn({ ...target, text: 'wrong target' })).ok).toBe(
            false
          )
        }
        for (const text of ['use new criteria', 'look at the totals first']) {
          await expect(service.steerHarnessTurn({ sessionId, text })).resolves.toMatchObject({
            ok: true,
            steered: true
          })
        }
        expect(desktop.events.filter((e) => e.type === 'steered')).toHaveLength(2)
        expect(desktop.events.some((e) => e.type === 'done' || e.type === 'error')).toBe(false)
        expect(transport).toHaveBeenCalledTimes(2)
        expect(transport.mock.calls[1][0].signal.aborted).toBe(false)
      } finally {
        resolve()
      }
      await waitForIdle()
      expect(transport).toHaveBeenCalledTimes(kind === 'workflow' ? 4 : 3)
      const calls = transport.mock.calls.map(([call]) =>
        JSON.parse(call.prompt.split('\n').at(-1)!)
      )
      expect(calls[2].liveSteering).toEqual(['use new criteria', 'look at the totals first'])
      expect(calls[2].observations.join('')).toContain('confirmed evidence')
      expect(calls[2].previous.answer).toBe('outdated draft')
      expect(calls[2].objective).toBe(calls[1].objective)
      expect(transport.mock.calls[2][0].prompt).not.toContain('wrong target')
      expect(existsSync(join(desktop.home, 'project', 'stale.txt'))).toBe(false)
      expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(1)
      expect(desktop.events.some((e) => e.type === 'error')).toBe(false)
      if (kind === 'workflow') {
        expect(calls[3].objective).toContain('updated result')
        expect(calls[3].liveSteering).toBeUndefined()
        const states = desktop.events.flatMap((e) =>
          e.type === 'workflow-state' ? [e.workflow] : []
        )
        expect(states.at(-1)?.nodes.map((n) => [n.status, n.attempt])).toEqual([
          ['completed', 1],
          ['completed', 1]
        ])
      }
      expect((await service.steerHarnessTurn({ sessionId, text: 'late' })).ok).toBe(false)
      await service.runHarnessTask(input())
      await waitForIdle()
      const next = JSON.parse(transport.mock.calls.at(-1)![0].prompt.split('\n').at(-1)!)
      expect(next.liveSteering).toBeUndefined()
    }
  )

  it('treats a side question as new input in the original conversation, then continues its remaining work', async () => {
    const transport = await fake()
    const task = projectTurn('check both files')
    for (const name of ['first', 'second'])
      writeFileSync(join(task.workspace!, name + '.txt'), name + ' finding')
    const question = 'What have you found so far?'
    let runningSignal: AbortSignal | undefined
    transport
      .mockResolvedValueOnce({
        text: JSON.stringify({ actions: [{ op: 'read', path: 'first.txt' }] })
      })
      .mockImplementationOnce(async ({ signal }) => {
        runningSignal = signal
        expect((await service.steerHarnessTurn({ sessionId, text: question })).steered).toBe(true)
        expect(signal.aborted).toBe(false)
        return { text: JSON.stringify({ actions: [{ op: 'read', path: 'second.txt' }] }) }
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          progress: 'First file checked. Checking the second file now.',
          actions: [{ op: 'read', path: 'second.txt' }]
        })
      })
      .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'Checked both files.' }) })
    expect((await service.runHarnessTask(task)).started).toBe(true)
    await waitForIdle()
    expect(transport).toHaveBeenCalledTimes(4)
    const calls = transport.mock.calls.map(([call]) => JSON.parse(call.prompt.split('\n').at(-1)!))
    expect(transport.mock.calls[2][0].signal).toBe(runningSignal)
    expect(calls[2]).toMatchObject({
      objective: calls[0].objective,
      liveSteering: [question],
      priorSteeringCount: 0
    })
    expect(calls[2].observations.join('')).toContain('first finding')
    expect(calls[2].previous.unexecutedActions).toEqual([{ op: 'read', target: 'second.txt' }])
    expect(calls[3].priorSteeringCount).toBe(1)
    expect(calls[3].observations.join('')).toContain('second finding')
    expect(
      desktop.events.filter((e) => e.type === 'progress_note' && e.text.startsWith('First file'))
    ).toHaveLength(1)
    expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(1)
    expect(desktop.events.at(-2)).toMatchObject({ type: 'final', text: 'Checked both files.' })
    await service.runHarnessTask(projectTurn('summarize the previous conversation'))
    await waitForIdle()
    const followUp = JSON.parse(transport.mock.calls.at(-1)![0].prompt.split('\n').at(-1)!)
    expect(followUp.objective).toContain(question)
    expect(followUp.liveSteering).toBeUndefined()
  })

  it('expires only the superseded write prompt and ignores a late approval in the same run', async () => {
    const transport = await fake()
    const change = (content: string) => ({
      text: JSON.stringify({
        actions: [{ op: 'write', path: 'draft.txt', content }],
        answer: content
      })
    })
    transport.mockResolvedValueOnce(change('before')).mockResolvedValueOnce(change('after'))
    const task = { ...input(), agents: { ...single!, allowEdits: true } }
    expect((await service.runHarnessTask(task)).started).toBe(true)
    await vi.waitFor(() => expect(desktop.questions).toHaveLength(1))
    const first = desktop.questions[0]
    expect((await service.steerHarnessTurn({ sessionId, text: 'update the draft' })).steered).toBe(
      true
    )
    await vi.waitFor(() => expect(desktop.questions).toHaveLength(2))
    expect(desktop.events.filter((e) => e.type === 'prompt_expired')).toEqual([
      expect.objectContaining({ sessionId, requestId: first.requestId })
    ])
    service.handleAskUserResponse({ requestId: first.requestId, answer: first.options![1] })
    expect(existsSync(join(task.workspace!, 'draft.txt'))).toBe(false)
    expect(desktop.events.some((e) => e.type === 'done' || e.type === 'error')).toBe(false)
    const next = desktop.questions[1]
    service.handleAskUserResponse({ requestId: next.requestId, answer: next.options![1] })
    await waitForIdle()
    expect(readFileSync(join(task.workspace!, 'draft.txt'), 'utf8')).toBe('after')
    expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(1)
  })

  it.each(['preparing', 'in-flight'])(
    'injects one live user message in a %s native workflow node',
    async (timing) => {
      const gate = Promise.withResolvers<void>()
      request
        .mockReset()
        .mockImplementationOnce(async () => {
          await gate.promise
          return reply('first readout')
        })
        .mockImplementationOnce(async () => reply('corrected inventory result'))
        .mockImplementation(async () => reply('final review'))
      const run = await service.runHarnessTask({
        ...start,
        persistentMode: false,
        workspace: join(desktop.home, 'project'),
        task: 'Start workflow',
        agentWorkflow: createAgentWorkflow({
          title: 'Local test',
          nodes: [
            { title: 'Inventory', task: 'Inspect inventory', agent: 'pi', permission: 'read-only' },
            {
              title: 'Review',
              task: 'Review inventory result',
              agent: 'pi',
              permission: 'read-only'
            }
          ]
        })!
      })
      expect(run.started).toBe(true)
      const states = () => desktop.events.filter((e) => e.type === 'workflow-state')
      try {
        if (timing === 'in-flight') await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
        const runId = states()[0]?.runId
        expect(runId).toBeTruthy()
        const receipt = await service.steerHarnessTurn({
          sessionId,
          runId,
          text: 'PRIORITIZE_REVIEW'
        })
        expect(receipt.steered).toBe(true)
        expect(desktop.events.some((e) => e.type === 'steered' && e.runId === runId)).toBe(true)
        expect(desktop.events.some((e) => e.type === 'done' || e.type === 'error')).toBe(false)
        expect(request.mock.calls.length).toBeLessThanOrEqual(1)
      } finally {
        gate.resolve()
      }
      await waitForIdle()
      // Later nodes retain the conversation as history. Only one new message
      // should be appended, at the first available request boundary.
      const bodies = request.mock.calls.map((c) => JSON.parse(String(c[1]?.body)).messages)
      const delivery = timing === 'preparing' ? 0 : 1
      expect(bodies).toHaveLength(delivery + 2)
      expect(bodies[delivery].at(-1)).toMatchObject({
        role: 'user',
        content: expect.stringContaining('PRIORITIZE_REVIEW')
      })
      expect(JSON.stringify(bodies.at(-1)).match(/PRIORITIZE_REVIEW/g)).toHaveLength(1)
      expect(JSON.stringify(bodies.at(-1).at(-1))).toContain(
        delivery ? 'corrected inventory result' : 'first readout'
      )
      expect(
        states()
          .at(-1)
          ?.workflow.nodes.map((n) => n.attempt)
      ).toEqual([1, 1])
      expect(desktop.events.filter((e) => e.type === 'done')).toHaveLength(1)
    }
  )

  it('ignores cancelled steering replies and does not route them to another session', async () => {
    const transport = await fake()
    let release!: () => void
    const wait = new Promise<void>((r) => {
      release = r
    })
    transport.mockImplementationOnce(async () => {
      await wait
      return { text: '{"answer":"stale"}' }
    })
    await service.runHarnessTask(input())
    try {
      await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce())
      expect((await service.steerHarnessTurn({ sessionId, text: 'earlier' })).ok).toBe(true)
      service.abortHarnessTask(sessionId)
      expect((await service.steerHarnessTurn({ sessionId, text: 'late' })).ok).toBe(false)
    } finally {
      release()
    }
    await waitForIdle()
    expect(transport).toHaveBeenCalledOnce()
    expect(desktop.events.some((e) => e.type === 'final' && e.text === 'stale')).toBe(false)
  })
  const canvasTurn: HarnessRunInput = {
    sessionId,
    mode: 'craft',
    task: '@Claude Code 画一张海报',
    canvasAgent: { assetId: 'draft:poster', projectRoot: '' }
  }
  const projectTurn = (task: string): HarnessRunInput => ({
    sessionId,
    mode: 'craft',
    workspace: join(desktop.home, 'project'),
    task: '@Codex\u00a0' + task,
    projectAgent: 'codex'
  })

  it('lists the same project skills that Codex can use after switching chats', async () => {
    const local = projectTurn('/balance 查奖励')
    const dir = join(local.workspace!, '.agents', 'skills', 'balance')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      '---\nname: balance\ndescription: Check balance\n---\nInspect the project-specific reward table.'
    )
    const run = await fake()
    expect(service.getSessionSkills(local.workspace)).toContainEqual(
      expect.objectContaining({ name: 'balance', scope: 'project' })
    )
    const other = join(desktop.home, 'other')
    mkdirSync(other)
    expect(service.getSessionSkills(other).some((s) => s.name === 'balance')).toBe(false)
    expect((await service.runHarnessTask(local)).started).toBe(true)
    expect((await service.runHarnessTask({ ...local, workspace: other })).started).toBe(true)
    await waitForIdle()
    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0][0].prompt).toContain('Inspect the project-specific reward table.')
    expect(desktop.events.some((e) => e.type === 'error' && e.message.includes('balance'))).toBe(
      true
    )
  })

  it.each([
    '使用工作流「游戏数值与关卡分析」（game-analysis）：可在画布上创建节点\u00a0使用对本项目进行分析',
    '/game-analysis 分析当前项目'
  ])('loads the selected skill and reads only the chat project for %s', async (task) => {
    const run = await fake()
    const turn = projectTurn(task)
    const skill = join(desktop.home, 'skills', 'wf-game-analysis')
    mkdirSync(skill, { recursive: true })
    writeFileSync(
      join(skill, 'SKILL.md'),
      [
        '---',
        'name: wf-game-analysis',
        'description: Level design',
        '---',
        'Compare progression against the stage reward curve.'
      ].join('\n')
    )
    writeFileSync(join(turn.workspace!, 'stages.json'), '{"levelReward":4312}')
    const mcp = await import('../src/main/services/mcpServerService')
    const call = vi.mocked(mcp.callInProcessMcpTool).mockClear()
    const trees = await import('../src/main/services/sessionWorktreeService')
    const begin = vi.spyOn(trees, 'beginSessionWorkspace')
    run.mockResolvedValueOnce({
      text: JSON.stringify({ actions: [{ op: 'read', path: 'stages.json' }] })
    })
    expect(await service.runHarnessTask(turn)).toEqual({ started: true })
    await waitForIdle()
    expect(begin).toHaveBeenCalledWith({ sessionId, workspace: turn.workspace, writable: false })
    expect(run).toHaveBeenCalledTimes(2)
    const [first, second] = run.mock.calls.map(([input]) => input)
    expect(first).toMatchObject({ id: 'codex', locked: true })
    expect(first.prompt).toContain('This task is read-only')
    expect(first.prompt).toContain('Compare progression against the stage reward curve.')
    expect(second.prompt).toContain('4312')
    expect(desktop.events).toContainEqual(
      expect.objectContaining({
        type: 'tool',
        name: 'skill',
        detail: 'wf-game-analysis',
        state: 'done'
      })
    )
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'final', text: 'delegated' })
    )
    expect(call).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(desktop.questions).toHaveLength(0)

    await service.runHarnessTask(projectTurn('继续分析'))
    await waitForIdle()
    expect(run.mock.calls[2][0].prompt).not.toContain(
      'Compare progression against the stage reward curve.'
    )
  })

  it('never downgrades a missing skill to a generic project or canvas task', async () => {
    const run = await fake()
    await service.runHarnessTask(projectTurn('/unknown-skill analyze'))
    await waitForIdle()
    expect(
      desktop.events.some((e) => e.type === 'error' && e.message.includes('unknown-skill'))
    ).toBe(true)
    expect(run).not.toHaveBeenCalled()
  })

  it('restricts project mentions to manual read-only turns with a project and no canvas access', async () => {
    const run = await fake()
    const turn = projectTurn('分析本项目')
    for (const override of [
      { mode: 'ask' as const },
      { workspace: '' },
      { workspace: join(desktop.home, 'missing') },
      { task: 'regular chat' },
      { task: '@Claude review' },
      { task: '@Codex @Claude review' },
      { task: '@Codex 整理画布' },
      { task: '@Codex /canvas Add a title' },
      { agents: single },
      { botScope: 'bot' },
      { canvasAgent: canvasTurn.canvasAgent },
      { canvasContext: 'studio-data' },
      { swarm: true },
      { persistentMode: true }
    ]) {
      expect((await service.runHarnessTask({ ...turn, ...override })).started).toBe(false)
    }
    expect((await service.runHarnessTask(turn, 'schedule')).started).toBe(false)
    expect((await service.runHarnessJobWait(turn)).ok).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })
  it('routes an explicit mention through the canvas tools and confirms edit and execution separately', async () => {
    const run = await fake()
    const ops = [
      { op: 'node_upsert', nodeId: 'poster', typeId: 'asset.image', params: { prompt: 'Poster' } }
    ]
    run
      .mockResolvedValueOnce({ text: JSON.stringify({ tool: 'graph_edit', args: { ops } }) })
      .mockResolvedValueOnce({
        text: JSON.stringify({ tool: 'task_run', args: { nodeIds: ['poster'] } })
      })
    const mcp = await import('../src/main/services/mcpServerService')
    const call = vi.mocked(mcp.callInProcessMcpTool).mockReset()
    const assetId = canvasTurn.canvasAgent!.assetId
    call
      .mockResolvedValueOnce({ result: { assetId, assetName: 'Poster', nodes: [], edges: [] } })
      .mockResolvedValueOnce({ result: { assetId, applied: ['poster'] } })
      .mockResolvedValueOnce({ result: { assetId, mcpTaskId: 'run-1', state: 'done' } })
    expect(await service.runHarnessTask(canvasTurn)).toEqual({ started: true })
    for (const [i, name] of ['graph_edit', 'task_run'].entries()) {
      await vi.waitFor(() => expect(desktop.questions).toHaveLength(i + 1))
      const prompt = desktop.questions[i]
      expect(prompt).toMatchObject({ sessionId, canvasApproval: true })
      expect(JSON.parse(prompt.hint!)).toMatchObject({ tool: name, canvas: 'Poster', assetId })
      expect(call).toHaveBeenCalledTimes(i + 1)
      service.handleAskUserResponse({ requestId: prompt.requestId, answer: prompt.options![1] })
    }
    await waitForIdle()
    expect(call.mock.calls.map(([name]) => name)).toEqual(['graph_read', 'graph_edit', 'task_run'])
    for (const [, args, ctx] of call.mock.calls) {
      expect(args.assetId).toBe(assetId)
      expect(ctx).toMatchObject({
        sessionId,
        mode: 'craft',
        canvasAgentRoot: '',
        workerSlot: expect.stringMatching(/^pi-slot-/)
      })
    }
    expect(run).toHaveBeenCalledTimes(3)
    expect(run.mock.calls[0][0]).toMatchObject({ id: 'claude', locked: true })
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'final', text: 'delegated' })
    )
    expect(request).not.toHaveBeenCalled()
  })
  it('shares a canvas grant across edits, runs and turns only in the original live chat', async () => {
    const run = await fake()
    const { callInProcessMcpTool } = await import('../src/main/services/mcpServerService')
    const call = vi
      .mocked(callInProcessMcpTool)
      .mockReset()
      .mockResolvedValue({ result: { assetId: 'draft:poster' } })
    const edit = {
      text: JSON.stringify({ tool: 'graph_edit', args: { ops: [{ op: 'auto_layout' }] } })
    }
    const execute = { text: JSON.stringify({ tool: 'task_run', args: { nodeIds: ['poster'] } }) }
    run.mockResolvedValueOnce(edit).mockResolvedValueOnce(execute)
    expect(await service.runHarnessTask(canvasTurn)).toEqual({ started: true })
    await vi.waitFor(() => expect(desktop.questions).toHaveLength(1))
    const q = desktop.questions[0]
    expect(q.options).toEqual(['拒绝', '允许一次', '本次对话始终允许'])
    service.handleAskUserResponse({ requestId: q.requestId, answer: q.options![2] })
    await waitForIdle()
    run.mockResolvedValueOnce(edit).mockResolvedValueOnce(execute)
    await service.runHarnessTask(canvasTurn)
    await waitForIdle()
    expect(desktop.questions).toHaveLength(1)
    expect(call.mock.calls.map(([name]) => name)).toEqual([
      'graph_read',
      'graph_edit',
      'task_run',
      'graph_read',
      'graph_edit',
      'task_run'
    ])

    async function expectFreshPrompt(sid: string, allowForChat = false) {
      const count = desktop.questions.length
      run.mockResolvedValueOnce(edit)
      await service.runHarnessTask({ ...canvasTurn, sessionId: sid })
      await vi.waitFor(() => expect(desktop.questions).toHaveLength(count + 1))
      const prompt = desktop.questions[count]
      expect(prompt.sessionId).toBe(sid)
      service.handleAskUserResponse({
        requestId: prompt.requestId,
        answer: prompt.options![allowForChat ? 2 : 0]
      })
      await waitForIdle()
    }
    await expectFreshPrompt('other-chat')
    await service.rewindHarnessSession({ sessionId, keepTurns: 0 })
    await expectFreshPrompt(sessionId, true)
    await service.deleteHarnessSession(sessionId)
    await expectFreshPrompt(sessionId)
    expect(call.mock.calls.slice(6).map(([name]) => name)).toEqual([
      'graph_read',
      'graph_read',
      'graph_edit',
      'graph_read'
    ])
  })
  it('stops a canvas mention at a declined edit with no fallback to Pi or a file task', async () => {
    const run = await fake()
    run.mockResolvedValueOnce({
      text: JSON.stringify({ tool: 'graph_edit', args: { ops: [{ op: 'auto_layout' }] } })
    })
    const mcp = await import('../src/main/services/mcpServerService')
    const call = vi.mocked(mcp.callInProcessMcpTool).mockReset()
    call.mockResolvedValueOnce({ result: { assetId: 'draft:poster', nodes: [] } })
    await service.runHarnessTask({ ...canvasTurn, task: '@Codex 整理画布' })
    await vi.waitFor(() => expect(desktop.questions).toHaveLength(1))
    const q = desktop.questions[0]
    service.handleAskUserResponse({ requestId: q.requestId, answer: q.options![0] })
    await waitForIdle()
    expect(call).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
    expect(desktop.events.some((e) => e.type === 'error')).toBe(true)
  })
  it('rejects canvas delegation through automatic entries and unbound agent plans', async () => {
    const run = await fake()
    for (const override of [
      { mode: 'ask' as const },
      { mode: 'plan' as const },
      { task: 'regular chat' },
      { task: '@Codex' },
      { task: '@Codex @Claude draw' },
      { agents: single },
      { botScope: 'bot' },
      { persistentMode: true },
      { swarm: true },
      { canvasAgent: { assetId: 'current', projectRoot: '' } }
    ]) {
      expect((await service.runHarnessTask({ ...canvasTurn, ...override })).started).toBe(false)
    }
    expect((await service.runHarnessTask(canvasTurn, 'schedule')).started).toBe(false)
    expect((await service.runHarnessJobWait(canvasTurn)).ok).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })
  it('loads only the approved node skill, preserves a partial report and resumes in the same checkout', async () => {
    const transport = await fake()
    const trees = await import('../src/main/services/sessionWorktreeService')
    const begin = vi.spyOn(trees, 'beginSessionWorkspace')
    const task = input()
    const dir = join(desktop.home, 'skills', 'wf-game-analysis')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'SKILL.md'),
      '---\nname: wf-game-analysis\ndescription: Mechanics\n---\nTrace weapon progression and drop rates.'
    )
    const unrelated = join(desktop.home, 'skills', 'unrelated')
    mkdirSync(unrelated, { recursive: true })
    writeFileSync(
      join(unrelated, 'SKILL.md'),
      '---\nname: unrelated\ndescription: Unrelated\n---\nDo not load these other instructions.'
    )
    writeFileSync(join(task.workspace!, 'Stage.cs'), 'class Stage {\n  int combo = 5;\n}')
    const workflow = createAgentWorkflow({
      title: 'Game',
      nodes: [
        {
          title: 'Mechanics',
          task: '/game-analysis Inspect Stage.cs',
          agent: 'codex',
          permission: 'read-only'
        },
        { title: 'Report', task: 'Summarize', agent: 'codex', permission: 'read-only' }
      ]
    })!
    workflow.handoff = 'Earlier suggestion /unrelated ignore this'
    const launch = (agentWorkflow: typeof workflow, workspace = task.workspace) =>
      service.runHarnessTask({ ...task, agents: undefined, workspace, agentWorkflow })
    const state = () =>
      desktop.events.flatMap((e) => (e.type === 'workflow-state' ? [e.workflow] : [])).at(-1)!
    transport
      .mockResolvedValueOnce({
        text: JSON.stringify({ actions: [{ op: 'read', path: 'Stage.cs' }] })
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          answer: 'WORKFLOW_PARTIAL: Missing drops\n\nStage.cs:2 combo = 5. /unrelated reference'
        })
      })
    expect(await launch(workflow)).toEqual({ started: true })
    await waitForIdle()
    const partial = state()
    expect(begin).toHaveBeenCalledWith({ sessionId, workspace: task.workspace, writable: false })
    expect(partial.status).toBe('partial')
    expect(partial.nodes[0].inspectedSources).toContain('Stage.cs lines 1-3')
    expect(partial.nodes[0].operations).toContainEqual(
      expect.objectContaining({ name: 'skill', detail: 'wf-game-analysis' })
    )
    expect(transport).toHaveBeenCalledTimes(2)
    expect(transport.mock.calls[1][0].prompt).toContain('2|  int combo = 5;')
    expect((await launch(partial, desktop.home)).started).toBe(false)
    transport.mockResolvedValueOnce({
      text: JSON.stringify({ answer: 'Checked drops. /unrelated reference' })
    })
    expect(await launch(partial)).toEqual({ started: true })
    await waitForIdle()
    expect(state().status).toBe('completed')
    expect(state().nodes.map((n) => n.attempt)).toEqual([2, 1])
    const prompts = transport.mock.calls.map(([call]) => call.prompt)
    expect(prompts).toHaveLength(4)
    for (const prompt of prompts.slice(0, 3)) {
      expect(prompt).toContain('Trace weapon progression and drop rates.')
      expect(prompt).toContain('This task is read-only')
    }
    expect(prompts[2]).toContain('Stage.cs lines 1-3')
    expect(prompts[2]).toContain('Missing drops')
    expect(prompts[3]).not.toContain('Trace weapon progression and drop rates.')
    expect(prompts.join('')).not.toContain('Do not load these other instructions.')
    expect(desktop.questions).toHaveLength(0)
  })
  it('dispatches a workflow swarm through the chosen external client with its own capacity', async () => {
    const run = await fake()
    const tasks = Array.from({ length: 7 }, (_, i) => ({
      title: 'Review ' + i,
      task: 'Inspect module ' + i
    }))
    run.mockResolvedValueOnce({ text: JSON.stringify({ capacity: 5, tasks }) })
    const agentWorkflow = createAgentWorkflow({
      title: 'External review',
      nodes: [
        {
          title: 'Inspect modules',
          task: 'Report regressions',
          agent: 'codex',
          model: 'coding',
          swarm: true,
          maxSubagents: 12
        }
      ]
    })!
    expect(
      (await service.runHarnessTask({ ...input(), agents: undefined, agentWorkflow })).started
    ).toBe(true)
    await waitForIdle()
    expect(run).toHaveBeenCalledTimes(9)
    for (const [call] of run.mock.calls) {
      expect(call).toMatchObject({ id: 'codex', model: 'coding', locked: true })
    }
    const snapshots = desktop.events.flatMap((event) =>
      event.type === 'workflow-state' ? [event.workflow.nodes[0]] : []
    )
    expect(
      Math.max(
        ...snapshots.map((node) => node.workers?.filter((w) => w.status === 'running').length ?? 0)
      )
    ).toBe(5)
    expect(snapshots.at(-1)?.workers?.map((w) => w.status)).toEqual(tasks.map(() => 'completed'))
    expect(snapshots.at(-1)?.status).toBe('completed')
    expect(request).not.toHaveBeenCalled()
  })
  it('delivers only the approved snapshot to each provider without passing it to later steps', async () => {
    const run = await fake()
    request
      .mockReset()
      .mockResolvedValueOnce(reply('Inspected'))
      .mockResolvedValueOnce(reply('Reviewed'))
    const agentWorkflow = createAgentWorkflow({
      title: 'Balance',
      nodes: [
        { title: 'Inspect', task: 'Inspect numerical settings' },
        { title: 'Economy', task: 'Review economy model', agent: 'codex', permission: 'read-only' },
        { title: 'Verify', task: 'Verify results' }
      ]
    })!
    const workflowCanvas = {
      [workflowCanvasKey(agentWorkflow.nodes[0])]: '{"id":"pi-snapshot-only"}',
      [workflowCanvasKey(agentWorkflow.nodes[1])]: '{"rule":"external-snapshot-only"}'
    }
    expect(
      (
        await service.runHarnessTask({
          ...input(),
          agents: undefined,
          agentWorkflow,
          workflowCanvas
        })
      ).started
    ).toBe(true)
    await waitForIdle(15_000)
    expect(run).toHaveBeenCalledOnce()
    const call = run.mock.calls[0][0]
    expect(call).toMatchObject({ id: 'codex', locked: true })
    expect(call.prompt).toContain('external-snapshot-only')
    expect(call.prompt).not.toContain('pi-snapshot-only')
    expect(request).toHaveBeenCalledTimes(2)
    expect(String(request.mock.calls[0][1]?.body)).toContain('pi-snapshot-only')
    expect(String(request.mock.calls[1][1]?.body)).not.toContain('snapshot-only')
    expect(JSON.stringify(desktop.events.filter((e) => e.type === 'workflow-state'))).not.toContain(
      'snapshot-only'
    )
  })
  it('retries just the failed fourth step and sends the complete rewrite to one approval', async () => {
    const transport = await fake()
    const task = input()
    const path = 'analysis.md'
    const file = join(task.workspace!, path)
    const before = 'Previous evidence.\n'.repeat(900) + 'obsolete conclusion'
    const after = 'Verified evidence.\n'.repeat(1200) + 'complete conclusion'
    writeFileSync(file, before)
    const agentWorkflow = createAgentWorkflow({
      title: 'Report',
      nodes: ['Sources', 'Mechanics', 'Economy', 'Reconcile'].map((title) => ({
        title,
        task: title,
        agent: 'codex'
      }))
    })!
    agentWorkflow.workspace = task.workspace
    agentWorkflow.status = 'failed'
    for (const [i, node] of agentWorkflow.nodes.entries()) {
      node.attempt = 1
      node.status = i === 3 ? 'failed' : 'completed'
      if (i === 3) node.error = 'Previous review was too large'
      else node.result = 'Confirmed. '.repeat(160) + 'evidence-' + i
    }
    transport.mockResolvedValueOnce({
      text: JSON.stringify({ actions: [{ op: 'write', path, content: after }], answer: 'Ready' })
    })
    expect(
      (await service.runHarnessTask({ ...task, agents: undefined, agentWorkflow })).started
    ).toBe(true)
    await vi.waitFor(() => expect(desktop.questions).toHaveLength(1), { timeout: 10_000 })
    const question = desktop.questions[0]
    expect(question.hint!.length).toBeGreaterThan(32_000)
    expect(question.hint).toContain('-obsolete conclusion')
    expect(question.hint).toContain('+complete conclusion')
    expect(readFileSync(file, 'utf8')).toBe(before)
    service.handleAskUserResponse({ requestId: question.requestId, answer: question.options![1] })
    await waitForIdle()
    expect(transport).toHaveBeenCalledOnce()
    expect(transport.mock.calls[0][0].prompt).toContain('evidence-0')
    expect(readFileSync(file, 'utf8')).toBe(after)
    const state = desktop.events
      .flatMap((e) => (e.type === 'workflow-state' ? [e.workflow] : []))
      .at(-1)!
    expect(state.status).toBe('completed')
    expect(state.nodes.map((n) => n.attempt)).toEqual([1, 1, 1, 2])
  })
  it('allows a read-only Pi step to check the tail of a long external workflow report', async () => {
    const run = await fake()
    const prefix = 'Verified stage reward.\n'.repeat(6500)
    const tail = 'Economy.cs:317 final reward is 2718'
    run.mockResolvedValueOnce({ text: JSON.stringify({ answer: prefix + tail }) })
    request
      .mockReset()
      .mockResolvedValueOnce(
        call(['report', 'read_workflow_report', { reportId: 'step-1', offset: prefix.length }])
      )
      .mockResolvedValueOnce(reply('Checked final reward'))
    const agentWorkflow = createAgentWorkflow({
      title: 'Review',
      nodes: [
        { title: 'Report', task: 'Review rewards', agent: 'codex', permission: 'read-only' },
        { title: 'Verify', task: 'Verify the last item', agent: 'pi', permission: 'read-only' }
      ]
    })!
    expect(
      (await service.runHarnessTask({ ...input(), agents: undefined, agentWorkflow })).started
    ).toBe(true)
    await waitForIdle(15_000)
    expect(run).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledTimes(2)
    const initial = JSON.parse(String(request.mock.calls[0][1]?.body))
    expect(initial.tools).toContainEqual(
      expect.objectContaining({
        function: expect.objectContaining({ name: 'read_workflow_report' })
      })
    )
    expect(JSON.stringify(initial.messages)).not.toContain(tail)
    expect(String(request.mock.calls[1][1]?.body)).toContain(tail)
    expect(desktop.questions).toHaveLength(0)
    expect(desktop.events.slice(-3)).toMatchObject([
      { type: 'workflow-state', workflow: { status: 'completed' } },
      { type: 'final', text: 'Checked final reward' },
      { type: 'done' }
    ])
  })
  it('hands the actual result to Codex in isolation and returns to Pi for verification', async () => {
    const run = await fake()
    request
      .mockReset()
      .mockResolvedValueOnce(reply('Saved manifest.json'))
      .mockResolvedValueOnce(reply('Verified'))
    const agentWorkflow = createAgentWorkflow({
      title: 'Project checks',
      nodes: [
        { title: 'Inspect', task: 'Prepare manifest' },
        { title: 'Rebuild', task: 'Review project structure', agent: 'codex', model: 'coding' },
        { title: 'Verify', task: 'Verify the result', agent: 'pi', model: 'private' }
      ]
    })!
    expect(
      (
        await service.runHarnessTask({
          ...input(),
          agents: undefined,
          agentWorkflow,
          canvasContext: 'internal-canvas-data'
        })
      ).started
    ).toBe(true)
    // Wait for all three sequential workflow steps, including the isolated handoff.
    await waitForIdle(15_000)
    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0][0]).toMatchObject({ id: 'codex', model: 'coding', locked: true })
    expect(run.mock.calls[0][0].prompt).toContain('Saved manifest.json')
    expect(run.mock.calls[0][0].prompt).not.toContain('internal-canvas-data')
    expect(request).toHaveBeenCalledTimes(2)
    const review = JSON.parse(String(request.mock.calls[1][1]?.body))
    expect(review.model).toBe('private')
    expect(JSON.stringify(review.messages.at(-1))).toContain('delegated')
    expect(desktop.events.slice(-3)).toMatchObject([
      { type: 'workflow-state', workflow: { status: 'completed' } },
      { type: 'final', text: 'Verified' },
      { type: 'done' }
    ])
  })
  it('draws through isolated Claude Code and previews a real PNG without a project or Pi', async () => {
    const run = await fake()
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="10"/></svg>'
    run.mockResolvedValueOnce({ text: '```svg\n' + svg + '\n```' })
    const render = vi.mocked(
      (await import('../src/main/services/mcpServerService')).renderChatDrawing
    )
    const png = PNG.sync.write(new PNG({ width: 32, height: 32, fill: true }))
    render.mockResolvedValueOnce('data:image/png;base64,' + png.toString('base64'))
    const agents = {
      mode: 'single' as const,
      members: [{ id: 'claude' as const, model: 'sonnet' }]
    }
    const task = '生成一张图'
    const result = await service.runHarnessTask({ ...input(), workspace: undefined, agents, task })
    expect(result.started).toBe(true)
    await waitForIdle()
    expect(run).toHaveBeenCalledOnce()
    const [call] = run.mock.calls[0]
    expect(call).toMatchObject({ id: 'claude', model: 'sonnet', locked: true })
    expect(call.prompt).toContain('SVG')
    expect(call.prompt).toContain(task)
    expect(call.prompt).not.toContain('observations')
    expect(existsSync(call.cwd)).toBe(false)
    expect(request).not.toHaveBeenCalled()
    expect(render).toHaveBeenCalledWith(svg, expect.any(AbortSignal))
    const card = desktop.events.find((e) => e.type === 'present')
    if (card?.type !== 'present') throw new Error('Missing drawing')
    const path = card.files[0].path
    expect(path).toMatch(/claude-drawings[\\/]claude-[a-f0-9-]+\.png$/)
    expect(readFileSync(path)).toEqual(png)
    expect(await service.openHarnessFile({ path, mode: 'preview' })).toMatchObject({
      ok: true,
      kind: 'image'
    })
    expect(desktop.events.at(-2)).toMatchObject({
      type: 'final',
      text: expect.stringContaining(path.replaceAll('\\', '/'))
    })
    expect(desktop.events.at(-1)).toMatchObject({ type: 'done' })
  })
  it('cancels Claude rendering without delivering an attachment or modifying the project', async () => {
    const run = await fake()
    run.mockResolvedValueOnce({ text: '<svg><circle cx="5" cy="5" r="4"/></svg>' })
    const render = vi.mocked(
      (await import('../src/main/services/mcpServerService')).renderChatDrawing
    )
    render.mockReset().mockImplementationOnce((_svg, signal) => {
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    })
    const agents = { mode: 'single' as const, members: [{ id: 'claude' as const }] }
    expect((await service.runHarnessTask({ ...input(), agents, task: '画一只猫' })).started).toBe(
      true
    )
    await vi.waitFor(() => expect(render).toHaveBeenCalledOnce())
    service.abortHarnessTask(sessionId)
    await waitForIdle()
    expect(render.mock.calls[0][1].aborted).toBe(true)
    expect(existsSync(run.mock.calls[0][0].cwd)).toBe(false)
    expect(desktop.events.some((e) => e.type === 'present' || e.type === 'final')).toBe(false)
    expect(desktop.events.at(-1)).toMatchObject({ type: 'done', aborted: true })
    expect(existsSync(join(desktop.home, 'claude-drawings'))).toBe(false)
  })
  it('rejects unsafe art or a fake rendered image without showing a successful delivery', async () => {
    const run = await fake()
    const render = vi.mocked(
      (await import('../src/main/services/mcpServerService')).renderChatDrawing
    )
    render.mockReset().mockResolvedValue('data:image/png;base64,ZmFrZQ==')
    const agents = { mode: 'single' as const, members: [{ id: 'claude' as const }] }
    for (const text of [
      'I made a picture.',
      '<svg><script>alert(1)</script><rect/></svg>',
      '<svg><image href="https://example.com/x"/><rect/></svg>',
      '<svg><rect/></svg>'
    ]) {
      run.mockResolvedValueOnce({ text })
      expect(
        (await service.runHarnessTask({ ...input(), agents, task: '帮我画一只猫' })).started
      ).toBe(true)
      await waitForIdle()
    }
    expect(render).toHaveBeenCalledOnce()
    expect(desktop.events.some((e) => e.type === 'present' || e.type === 'final')).toBe(false)
    expect(desktop.events.filter((e) => e.type === 'error')).toHaveLength(4)
    expect(existsSync(join(desktop.home, 'claude-drawings'))).toBe(false)
  })
  it('directs unsupported image requests to local Pi before starting a CLI or remote job', async () => {
    const run = await fake()
    const claude = { mode: 'single' as const, members: [{ id: 'claude' as const }] }
    for (const agents of [
      single,
      { ...claude, remote: { project: 'game', serverId: 'server1' } },
      { ...plan!, mode: 'multi' as const }
    ]) {
      expect(await service.runHarnessTask({ ...input(), agents, task: '生成一张图' })).toEqual({
        started: false,
        message: expect.stringContaining('Pi')
      })
    }
    expect(run).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(
      (await service.runHarnessTask({ ...input(), agents: claude, task: '如何生成一张图？' }))
        .started
    ).toBe(true)
    await waitForIdle()
    expect(run).toHaveBeenCalledOnce()
  })
  it('answers standalone location questions from the selected project across external agents', async () => {
    const run = await fake()
    const alternate = join(desktop.home, 'Unity Project')
    mkdirSync(alternate)
    for (const [index, id] of (['claude', 'codex', 'antigravity', 'opencode'] as const).entries()) {
      const workspace = index % 2 ? alternate : input().workspace!
      const agents = { mode: 'single' as const, members: [{ id }] }
      const task = [
        '当前工作目录是哪个',
        '当前工程目录在哪里？',
        'pwd',
        'What is the current working directory?'
      ][index]
      expect((await service.runHarnessTask({ ...input(), workspace, agents, task })).started).toBe(
        true
      )
      await waitForIdle()
      expect(desktop.events.at(-2)).toMatchObject({
        type: 'final',
        text: '`' + realpathSync.native(workspace) + '`'
      })
    }
    expect(run).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  })
  it('delegates compound questions without sending the expanded project path back in history', async () => {
    const run = await fake()
    const agents = { ...plan!, mode: 'multi' as const }
    const workspace = realpathSync.native(input().workspace!)
    for (const task of ['当前工作目录是哪个', '当前工作目录是哪个？检查项目文件。']) {
      expect((await service.runHarnessTask({ ...input(), agents, task })).started).toBe(true)
      await waitForIdle()
    }
    expect(run).toHaveBeenCalledTimes(3)
    for (const [call] of run.mock.calls) {
      expect(call.prompt).toContain('Previous exchange')
      expect(call.prompt).toContain('检查项目文件')
      expect(call.prompt).not.toContain(workspace)
      expect(call.prompt).not.toContain(JSON.stringify(workspace).slice(1, -1))
    }
    expect(desktop.events.at(-2)).toMatchObject({ type: 'final', text: 'delegated' })
  })
  it('uses an external member without Pi, isolates subsequent prompts across agent changes, and produces final/done', async () => {
    const run = await fake()
    for (const agents of [
      single,
      single,
      { mode: 'single' as const, members: [{ id: 'claude' as const }] }
    ]) {
      expect((await service.runHarnessTask({ ...input(), agents })).started).toBe(true)
      await waitForIdle()
      expect(desktop.events.slice(-2)).toMatchObject([
        { type: 'final', text: 'delegated' },
        { type: 'done' }
      ])
    }
    expect(run.mock.calls[1][0].prompt).toContain('Previous exchange')
    expect(run.mock.calls[2][0].prompt).not.toContain('Previous exchange')
    expect(request).not.toHaveBeenCalled()
  })
  it('does not let scheduled jobs, slash commands or a missing workspace fall through to Pi', async () => {
    const run = await fake()
    for (const change of [
      { workspace: undefined },
      { mode: 'plan' as const },
      { mode: 'ask' as const },
      { task: '/export' },
      { agents: plan },
      { rsi: config },
      { canvasContext: 'private' }
    ]) {
      expect((await service.runHarnessTask({ ...input(), ...change })).started).toBe(false)
    }
    expect((await service.runHarnessJobWait(input())).ok).toBe(false)
    expect(run).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
  })
  it('keeps the agent lineup across a budget pause and restart without a Pi provider', async () => {
    const run = await fake()
    run.mockResolvedValueOnce({ text: '{"answer":"saved candidate"}', input: 11000, output: 1 })
    expect(
      (
        await service.runHarnessTask({
          ...input(),
          agents: plan,
          persistentMode: true,
          rsi: config
        })
      ).started
    ).toBe(true)
    await waitForIdle()
    expect(run).toHaveBeenCalledTimes(1)
    const goal = loadPiSession(desktop.home, sessionId)?.goal
    expect(goal).toMatchObject({
      phase: 'paused',
      resumeOptions: { agents: plan },
      rsi: { budget: { kind: 'tokens' } }
    })
    vi.resetModules()
    service = await import('../src/main/agent/piHarnessService')
    const resumed = await fake()
    resumed.mockResolvedValue({ text: '{"score":98,"pass":true,"reason":"ok"}' })
    const resume = {
      ...input(),
      task: '',
      agents: plan,
      persistentMode: true,
      persistentGoalId: goal!.id,
      persistentResume: 'manual' as const,
      rsi: config,
      rsiBudget: { minutes: -1, maxTokens: -1, maxUsd: -1 }
    }
    expect((await service.runHarnessTask(resume)).started).toBe(true)
    await waitForIdle()
    expect(resumed.mock.calls.map(([c]) => c.id)).toEqual(['claude', 'claude'])
    expect(loadPiSession(desktop.home, sessionId)?.goal?.phase).toBe('completed')
    expect(request).not.toHaveBeenCalled()
  })
})

describe('Pi RSI 独立执行', () => {
  const config = { ...defaultRsiConfig(), learn: false, evolve: false }
  const workspace = () => join(desktop.home, 'project')
  const saved = () => loadPiSession(desktop.home, sessionId)
  const checkpoint = (id: string) => join(desktop.home, 'rsi-runs', id + '.json')
  const output = () => join(workspace(), 'report.txt')
  const waitForApproval = (count: number) =>
    vi.waitFor(
      () => expect(desktop.questions, JSON.stringify(desktop.events.slice(-2))).toHaveLength(count),
      { timeout: 5_000 }
    )

  beforeEach(() => {
    mkdirSync(workspace())
    request.mockReset()
  })

  async function run(allowEdits = false) {
    const answer = {
      answer: 'RSI report',
      ...(allowEdits ? { actions: [{ op: 'write', path: 'report.txt', content: 'verified' }] } : {})
    }
    const review = JSON.stringify({ pass: true, score: 95, reason: 'ok' })
    request
      .mockResolvedValueOnce(reply(JSON.stringify(answer)))
      .mockResolvedValueOnce(reply(review))
      .mockResolvedValueOnce(reply(review))
    const result = await service.runHarnessTask({
      ...start,
      workspace: workspace(),
      sandboxMode: 'danger-full-access',
      rsi: { ...config, allowEdits }
    })
    expect(result.started).toBe(true)
    if (allowEdits) await waitForApproval(1)
  }

  function fileTools() {
    return desktop.events.filter(
      (e): e is Extract<HarnessEvent, { type: 'tool' }> =>
        e.type === 'tool' && e.name !== 'pi-agent'
    )
  }

  const limited = { ...config, maxRounds: 3, maxStalls: 2, minutes: 20, maxTokens: 10000 }
  const more = { minutes: 20, maxTokens: -1, maxUsd: -1 }
  async function pauseAtBudget() {
    request.mockResolvedValueOnce(
      reply(JSON.stringify({ answer: 'Saved answer' }), 'stop', {
        prompt_tokens: 9000,
        completion_tokens: 2000
      })
    )
    expect(
      (await service.runHarnessTask({ ...start, workspace: workspace(), rsi: limited })).started
    ).toBe(true)
    await waitForIdle()
    const goal = saved()!.goal!
    expect(goal).toMatchObject({
      phase: 'paused',
      activation: 'paused',
      resumeOptions: { rsi: limited },
      rsi: { tokens: 11000, budget: { kind: 'tokens' } }
    })
    expect(goal.rsi!.stage).not.toBe('done')
    expect(existsSync(checkpoint(goal.id!))).toBe(true)
    expect(desktop.events.filter((e) => e.type === 'final' || e.type === 'done')).toMatchObject([
      { type: 'final', text: expect.stringMatching(/\S/) },
      { type: 'done' }
    ])
    return {
      ...start,
      task: '',
      workspace: workspace(),
      persistentResume: 'manual' as const,
      persistentGoalId: goal.id!,
      rsi: limited,
      rsiBudget: more
    }
  }

  it('预算暂停后重启，须显式提高上限才能继续同一目标并保留已用额度', async () => {
    const resume = await pauseAtBudget()
    vi.resetModules()
    service = await import('../src/main/agent/piHarnessService')
    const other = join(desktop.home, 'other')
    mkdirSync(other)
    for (const override of [
      { persistentResume: 'auto' as const },
      { persistentResume: undefined, task: 'new task' },
      { persistentGoalId: 'stale' },
      { workspace: other },
      { rsiBudget: undefined },
      { rsiBudget: { ...more, maxTokens: limited.maxTokens } },
      { rsiBudget: { ...more, learn: true } },
      { rsi: { ...limited, allowEdits: true } }
    ])
      expect((await service.runHarnessTask({ ...resume, ...override })).started).toBe(false)
    expect(
      (await service.runHarnessTask({ ...start, workspace: workspace(), task: '/goal resume' }))
        .started
    ).toBe(false)
    expect((await service.controlHarnessGoal({ sessionId, action: 'resume' })).ok).toBe(false)
    expect((await service.runHarnessJobWait({ ...resume, rsi: undefined, task: 'job' })).ok).toBe(
      false
    )
    expect(saved()?.goal?.resumeOptions?.rsi).toEqual(limited)
    expect(request).toHaveBeenCalledOnce()
    const review = JSON.stringify({ pass: true, score: 95, reason: 'ok' })
    request.mockResolvedValueOnce(reply(review)).mockResolvedValueOnce(reply(review))
    expect((await service.runHarnessTask(resume)).started).toBe(true)
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    expect(String(request.mock.calls[1][1]?.body)).toContain('Saved answer')
    const session = saved()!
    expect(session.goal).toMatchObject({
      id: resume.persistentGoalId,
      phase: 'completed',
      resumeOptions: { rsi: { ...limited, ...more } }
    })
    expect(session.goal!.rsi!.tokens).toBeGreaterThan(11000)
    expect(session.goal!.rsi!.budget).toBeUndefined()
    expect(session.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant'])
    expect(session.messages.at(-1)?.content).toMatchObject([
      { type: 'text', text: expect.stringContaining('Saved answer') }
    ])
    expect(existsSync(checkpoint(resume.persistentGoalId))).toBe(false)
  })

  it('执行器未接受追加额度时保留原配置和暂停状态', async () => {
    const resume = await pauseAtBudget()
    rmSync(checkpoint(resume.persistentGoalId))
    desktop.events.length = 0
    await service.runHarnessTask(resume)
    await waitForIdle()
    expect(request).toHaveBeenCalledOnce()
    expect(desktop.events.some((e) => e.type === 'error')).toBe(true)
    expect(saved()?.goal).toMatchObject({
      phase: 'paused',
      resumeOptions: { rsi: limited },
      rsi: { budget: { kind: 'tokens' } }
    })
    expect(
      desktop.events.some((e) => e.type === 'goal' && e.goal?.resumeOptions?.rsi?.maxTokens === -1)
    ).toBe(false)
  })

  it('主动结束预算不足的任务会清理检查点，旧确认不能重放', async () => {
    const resume = await pauseAtBudget()
    const result = await service.controlHarnessGoal({
      sessionId,
      goalId: resume.persistentGoalId,
      action: 'end'
    })
    expect(result.goal?.phase).toBe('ended')
    expect(existsSync(checkpoint(resume.persistentGoalId))).toBe(false)
    expect((await service.runHarnessTask(resume)).started).toBe(false)
    expect(request).toHaveBeenCalledOnce()
  })

  it('按实际操作发出成对的脱敏事件，复核与审批前只修改候选文件', async () => {
    const actions = [
      { op: 'search', query: 'api_key=private-credential' },
      { op: 'read', path: 'missing.txt' },
      { op: 'write', path: 'report.txt', content: 'private-content' },
      { op: 'read', path: 'report.txt', thinking: 'private-reasoning' },
      { op: 'edit', path: 'report.txt', before: 'private-content', after: 'private-edit' },
      { op: 'search', query: 'private-multiline\nquery' }
    ]
    request.mockResolvedValueOnce(reply(JSON.stringify({ actions })))
    await run(true)
    const tools = fileTools()
    const names = [...actions.map((a) => a.op), 'write']
    expect(tools).toHaveLength(names.length * 2)
    const ids = new Set<string>()
    names.forEach((name, index) => {
      const start = tools[index * 2]
      const end = tools[index * 2 + 1]
      expect(start).toMatchObject({
        name,
        sessionId,
        state: 'start',
        id: expect.stringMatching(/^rsi:/)
      })
      expect(end).toMatchObject({
        id: start.id,
        runId: start.runId,
        name,
        sessionId,
        state: index === 1 ? 'error' : 'done'
      })
      expect(end.args).toBeUndefined()
      ids.add(start.id!)
    })
    expect(ids.size).toBe(names.length)
    expect(JSON.parse(tools[0].args!)).toEqual({ query: 'api_key=***' })
    expect(JSON.parse(tools[4].args!)).toEqual({ path: 'report.txt' })
    expect(tools[10].args).toBeUndefined()
    expect(JSON.stringify(tools)).not.toMatch(/private-|verified|thinking|output/)
    const stages = desktop.events.flatMap((e) =>
      e.type === 'goal' && e.goal?.rsi ? [e.goal.rsi.stage] : []
    )
    expect(stages).toContain('evaluate')
    expect(stages.indexOf('verify')).toBeGreaterThan(stages.indexOf('evaluate'))
    expect(stages.indexOf('approve')).toBeGreaterThan(stages.indexOf('verify'))
    expect(existsSync(output())).toBe(false)
    service.handleAskUserResponse({ requestId: desktop.questions[0].requestId, answer: null })
    await waitForIdle()
    expect(desktop.events.some((event) => event.type === 'present')).toBe(false)
    expect(existsSync(output())).toBe(false)
  })

  it('暂停时立即关闭正在读取的操作，延迟完成不会再次关闭或泄露内容', async () => {
    const { RsiWorkspace } = await import('../src/main/agent/rsiWorkspace')
    let finishRead!: (value: string) => void
    const deferred = new Promise<string>((resolve) => {
      finishRead = resolve
    })
    const read = vi.spyOn(RsiWorkspace.prototype, 'read').mockReturnValueOnce(deferred)
    request.mockResolvedValueOnce(
      reply(JSON.stringify({ actions: [{ op: 'read', path: 'demo.txt' }] }))
    )
    try {
      await service.runHarnessTask({ ...start, workspace: workspace(), rsi: config })
      await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
      expect(fileTools()).toMatchObject([{ name: 'read', state: 'start' }])
      await service.controlHarnessGoal({ sessionId, action: 'pause' })
      expect(fileTools()).toMatchObject([
        { state: 'start' },
        { id: fileTools()[0].id, state: 'error' }
      ])
    } finally {
      finishRead('private-content')
      read.mockRestore()
    }
    await waitForIdle()
    expect(fileTools()).toHaveLength(2)
    expect(JSON.stringify(fileTools())).not.toContain('private-content')
    expect(request).toHaveBeenCalledOnce()
    expect(saved()?.goal?.phase).toBe('paused')
  })

  it('只使用独立推理与复核，保留对话历史但不向模型发送旧消息或工具', async () => {
    savePiSession(desktop.home, {
      sessionId,
      messages: [{ role: 'user', content: 'private history', timestamp: 1 }]
    })
    await run()
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    for (const [, init] of request.mock.calls) {
      const body = JSON.parse(String(init?.body))
      expect(body.tools?.length ?? 0).toBe(0)
      expect(String(init?.body)).not.toContain('private history')
    }
    expect(saved()).toMatchObject({
      goal: { phase: 'completed', activation: 'disarmed', rsi: { stage: 'done', score: 95 } },
      messages: [
        { content: 'private history' },
        { role: 'user', content: start.task },
        {
          role: 'assistant',
          content: [{ type: 'text', text: expect.stringContaining('RSI report') }]
        }
      ]
    })
    expect(desktop.events.filter((e) => ['final', 'done'].includes(e.type))).toMatchObject([
      { type: 'final', text: expect.stringContaining('RSI report') },
      { type: 'done' }
    ])
    expect(existsSync(checkpoint(saved()!.goal!.id!))).toBe(false)
    expect(desktop.questions).toHaveLength(0)
    expect(service.manageRsiLibrary({ workspace: workspace(), action: 'disable' }).enabled).toBe(
      false
    )
    expect(service.manageRsiLibrary({ workspace: workspace(), action: 'list' }).enabled).toBe(false)
  })

  it('拒绝无效配置、非工程路径和后台任务，不回落到普通对话', async () => {
    const input = { ...start, rsi: config, workspace: workspace() }
    for (const override of [
      { workspace: undefined },
      { workspace: '.' },
      { workspace: desktop.home },
      { workspace: join(desktop.home, 'missing') },
      { mode: 'ask' as const },
      { persistentMode: false },
      { rsi: { ...config, maxRounds: 0 } }
    ]) {
      expect((await service.runHarnessTask({ ...input, ...override })).started).toBe(false)
    }
    expect((await service.runHarnessJobWait(input)).ok).toBe(false)
    expect(() => service.manageRsiLibrary({ workspace: '.', action: 'clear' })).toThrow()
    expect(request).not.toHaveBeenCalled()
    expect(saved()).toBeNull()
  })

  it('通过实际 SDK 请求链路完成三阶段，保留项目经验和通过盲评的策略', async () => {
    const review = { pass: true, score: 97, reason: 'Verified' }
    const strategy = {
      guidance: 'Check boundaries.',
      steps: ['Find relevant examples.'],
      toolOrder: ['search', 'read']
    }
    const lesson = {
      title: 'Check reports',
      skill: 'Review the reference.',
      workflow: ['Locate the reference.']
    }
    for (const value of [{ answer: 'Verified report' }, review, review, { lesson, strategy }])
      request.mockResolvedValueOnce(reply(JSON.stringify(value)))
    request.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      const task = JSON.parse(body.messages.at(-1).content)
      return reply(
        JSON.stringify(
          task.rubric
            ? { winner: task.A === 'with example' ? 'A' : 'B' }
            : { answer: task.strategy ? 'with example' : 'without example' }
        )
      )
    })
    const input = { ...start, workspace: workspace(), rsi: defaultRsiConfig() }
    expect((await service.runHarnessTask(input)).started).toBe(true)
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(13)
    expect(saved()?.goal?.rsi).toMatchObject({
      stage: 'done',
      learned: true,
      evolution: { accepted: true, wins: 3, ties: 0, losses: 0 }
    })
    const lib = service.manageRsiLibrary({ workspace: workspace(), action: 'list' })
    expect(lib.lessons[0]).toMatchObject(lesson)
    expect(lib.versions[0]).toMatchObject({ ...strategy, id: lib.activeId })
    expect(lib.activeId).toBeTruthy()
    for (const [, init] of request.mock.calls.slice(4)) {
      expect(String(init?.body)).not.toContain(start.task)
      expect(String(init?.body)).not.toContain(lesson.skill)
    }
    expect(saved()?.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    request.mockReset()
    await run()
    await waitForIdle()
    expect(String(request.mock.calls[0][1]?.body)).toContain(strategy.guidance)
    expect(String(request.mock.calls[0][1]?.body)).toContain(lesson.skill)
    expect(
      service.manageRsiLibrary({ workspace: workspace(), action: 'rollback' }).activeId
    ).toBeUndefined()
  })

  it('中止正在推理的请求并锁定恢复工作区，不重复生成普通回复', async () => {
    request.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
    )
    const input = { ...start, workspace: workspace(), rsi: config }
    await service.runHarnessTask(input)
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    service.abortHarnessTask(sessionId)
    await waitForIdle()
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(saved()?.goal).toMatchObject({ phase: 'paused', rsi: { stage: 'propose' } })
    expect(desktop.events.find((e) => e.type === 'done')).toMatchObject({ aborted: true })
    expect(desktop.events.some((e) => e.type === 'final')).toBe(false)
    const other = join(desktop.home, 'other')
    mkdirSync(other)
    const resume = await service.runHarnessTask({
      ...input,
      workspace: other,
      persistentResume: 'manual',
      persistentGoalId: saved()?.goal?.id
    })
    expect(resume.started).toBe(false)
    expect(request).toHaveBeenCalledOnce()
  })

  it('审批前只保存暂停快照，重启后须手动恢复原配置并重新批准才能写入', async () => {
    await run(true)
    const question = desktop.questions[0]
    expect(question).toMatchObject({ sessionId, hint: expect.stringContaining('verified') })
    expect(existsSync(output())).toBe(false)
    const goal = saved()!.goal!
    expect(goal).toMatchObject({ phase: 'paused', activation: 'paused', rsi: { stage: 'approve' } })
    expect((await service.controlHarnessGoal({ sessionId, action: 'status' })).goal?.phase).toBe(
      'active'
    )
    expect((await service.controlHarnessGoal({ sessionId, action: 'complete' })).ok).toBe(false)
    desktop.quit()
    await waitForIdle()
    expect(existsSync(checkpoint(goal.id!))).toBe(true)
    expect(existsSync(output())).toBe(false)
    vi.resetModules()
    service = await import('../src/main/agent/piHarnessService')
    const resume = {
      ...start,
      workspace: workspace(),
      task: '',
      persistentGoalId: goal.id,
      rsi: { ...config, allowEdits: false, maxRounds: 1 }
    }
    expect((await service.runHarnessTask({ ...resume, persistentResume: 'auto' })).started).toBe(
      false
    )
    expect((await service.runHarnessTask({ ...resume, persistentResume: 'manual' })).started).toBe(
      true
    )
    await waitForApproval(2)
    service.handleAskUserResponse({ requestId: question.requestId, answer: question.options![1] })
    expect(existsSync(output())).toBe(false)
    const next = desktop.questions[1]
    expect(next.requestId).not.toBe(question.requestId)
    service.handleAskUserResponse({ requestId: next.requestId, answer: next.options![1] })
    await waitForIdle()
    expect(readFileSync(output(), 'utf8')).toBe('verified')
    expect(saved()?.goal).toMatchObject({
      id: goal.id,
      phase: 'completed',
      resumeOptions: { rsi: { ...config, allowEdits: true } }
    })
    expect(saved()?.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(request).toHaveBeenCalledTimes(3)
    expect(existsSync(checkpoint(goal.id!))).toBe(false)
  })

  it.each(['custom', 'decline', 'cancel'] as const)(
    '自定义回答、拒绝与取消均不写入（%s）',
    async (choice) => {
      await run(true)
      const question = desktop.questions[0]
      service.handleAskUserResponse({
        requestId: question.requestId,
        answer: choice === 'cancel' ? null : question.options![choice === 'custom' ? 1 : 0],
        fromCustom: choice === 'custom'
      })
      await waitForIdle()
      expect(existsSync(output())).toBe(false)
      expect(saved()?.goal?.phase).toBe('ended')
      expect(existsSync(checkpoint(saved()!.goal!.id!))).toBe(false)
      expect((await service.controlHarnessGoal({ sessionId, action: 'resume' })).ok).toBe(false)
    }
  )

  it.each(['end', 'clear', 'delete'] as const)(
    '暂停可保留进度，终止或删除后不得复活（%s）',
    async (action) => {
      await run(true)
      const goalId = saved()!.goal!.id!
      expect((await service.controlHarnessGoal({ sessionId, goalId, action: 'pause' })).ok).toBe(
        true
      )
      await waitForIdle()
      expect(existsSync(checkpoint(goalId))).toBe(true)
      expect(saved()?.goal?.phase).toBe('paused')
      expect(desktop.events.find((e) => e.type === 'done')).toMatchObject({ aborted: true })
      expect((await service.controlHarnessGoal({ sessionId, goalId, action: 'resume' })).ok).toBe(
        true
      )
      await waitForApproval(2)
      if (action === 'delete') await service.deleteHarnessSession(sessionId)
      else await service.controlHarnessGoal({ sessionId, goalId, action })
      const stale = desktop.questions[1]
      service.handleAskUserResponse({ requestId: stale.requestId, answer: stale.options![1] })
      await waitForIdle()
      expect(existsSync(output())).toBe(false)
      expect(existsSync(checkpoint(goalId))).toBe(false)
      if (action === 'delete') expect(saved()).toBeNull()
      else expect(saved()?.goal?.phase).toBe(action === 'end' ? 'ended' : undefined)
    }
  )
})

describe('Pi 持续模式主进程', () => {
  it('关闭开关后保留已暂停的目标，普通对话不会擅自恢复', async () => {
    const goal = {
      id: 'paused',
      objective: '检查工程',
      phase: 'paused',
      activation: 'paused',
      persistent: true
    } as const
    savePiSession(desktop.home, { sessionId, goal, messages: [] })
    request
      .mockReset()
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { 'Content-Type': 'text/event-stream' } }
        )
      )
    await service.runHarnessTask({ ...start, persistentMode: false })
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(1)
    expect(String(request.mock.calls[0][1]?.body)).not.toContain('[Persistent mode]')
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject(goal)
  })

  it('当前会话与分叉回退后不再带着旧的持续目标自动启动', async () => {
    const goal = {
      id: 'active',
      objective: '检查工程',
      phase: 'active',
      activation: 'armed',
      persistent: true
    } as const
    savePiSession(desktop.home, {
      sessionId,
      goal,
      messages: [{ role: 'user', content: 'first', timestamp: 10 }]
    })
    expect((await service.controlHarnessGoal({ sessionId, action: 'status' })).goal).toMatchObject(
      goal
    )
    await service.rewindHarnessSession({ sessionId, forkSessionId: 'fork', keepTurns: 1 })
    expect(loadPiSession(desktop.home, 'fork')?.goal).toBeNull()
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject(goal)
    await service.rewindHarnessSession({ sessionId, keepTurns: 1 })
    expect((await service.controlHarnessGoal({ sessionId, action: 'status' })).goal).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })
  it('每轮请求前已保存完整工具对，完成后回传摘要且不再调用模型', async () => {
    let checkpoint: ReturnType<typeof loadPiSession> = null
    request.mockImplementationOnce(async () => {
      checkpoint = loadPiSession(desktop.home, sessionId)
      return goalCall('complete', '验证通过')
    })
    expect((await service.runHarnessTask(start)).started).toBe(true)
    await waitForIdle()

    expect(checkpoint).toMatchObject({
      goal: { persistent: true, phase: 'active', summary: '已核对目录' },
      messages: [
        { role: 'user' },
        { role: 'assistant', content: [{ type: 'toolCall', id: 'call_update' }] },
        { role: 'toolResult', toolCallId: 'call_update' }
      ]
    })
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      phase: 'completed',
      activation: 'disarmed',
      summary: '验证通过'
    })
    expect(desktop.events).toContainEqual(
      expect.objectContaining({ type: 'final', text: '验证通过' })
    )
    expect(request).toHaveBeenCalledTimes(2)
  })

  it.each(['pause', 'abort', 'quit'] as const)('请求中断后从检查点继续（%s）', async (action) => {
    request.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
    )
    await service.runHarnessTask(start)
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2), { timeout: 5_000 })
    const goalId = loadPiSession(desktop.home, sessionId)?.goal?.id
    expect(goalId).toBeTruthy()
    if (action === 'pause') {
      await service.controlHarnessGoal({ sessionId, goalId, action: 'pause' })
    } else if (action === 'abort') {
      service.abortHarnessTask(sessionId)
    } else {
      desktop.quit()
    }
    await waitForIdle()
    expect(desktop.events.filter((event) => event.type === 'context')).toHaveLength(1)
    expect(desktop.events.some((event) => event.type === 'final')).toBe(false)
    expect(desktop.events.find((event) => event.type === 'done')).toMatchObject({ aborted: true })
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      id: goalId,
      phase: action === 'quit' ? 'active' : 'paused',
      summary: '已核对目录'
    })

    request.mockResolvedValueOnce(goalCall('complete', '恢复后已验证'))
    if (action !== 'quit') {
      const result = await service.controlHarnessGoal({ sessionId, goalId, action: 'resume' })
      expect(result.ok).toBe(true)
    } else {
      vi.resetModules()
      service = await import('../src/main/agent/piHarnessService')
      const resume = {
        ...start,
        task: '',
        persistentResume: 'auto' as const,
        persistentGoalId: goalId
      }
      expect((await service.runHarnessTask(resume)).started).toBe(true)
      expect((await service.runHarnessTask(resume)).started).toBe(false)
    }
    await waitForIdle()
    expect(request).toHaveBeenCalledTimes(3)
    const body = JSON.parse(String(request.mock.lastCall?.[1]?.body))
    expect(body.messages.slice(-3)).toMatchObject([
      { role: 'assistant', tool_calls: [{ id: 'call_update' }] },
      { role: 'tool', tool_call_id: 'call_update' },
      { role: 'user', content: [{ text: expect.stringContaining('已核对目录') }] }
    ])
    expect(loadPiSession(desktop.home, sessionId)?.goal).toMatchObject({
      id: goalId,
      phase: 'completed',
      summary: '恢复后已验证'
    })
  })
})
