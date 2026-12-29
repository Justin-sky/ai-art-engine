import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPiWorkspaceTools } from '../src/main/agent/piWorkspaceTools'
import type { ShellProgress } from '../src/shared/ipc'

it('keeps checkout file writes and shell working directories separate from old project paths', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pwt-'))
  const sourceRoot = join(root, 'source')
  const checkout = join(root, 'isolated')
  try {
    mkdirSync(sourceRoot)
    mkdirSync(checkout)
    const tools = createPiWorkspaceTools({ sourceRoot, getWorkspaceRoot: () => checkout })
    const write = tools.find((tool) => tool.name === 'write')!
    const bash = tools.find((tool) => tool.name === 'bash')!
    const file = join(sourceRoot, 'notes.txt')
    expect(write.prepareArguments!({ path: file, content: file })).toEqual({
      path: join(checkout, 'notes.txt'),
      content: file
    })
    await write.execute('write', { path: file, content: 'session' })
    expect(readFileSync(join(checkout, 'notes.txt'), 'utf8')).toBe('session')
    expect(existsSync(file)).toBe(false)
    const blocked = await bash.execute('blocked', { command: 'echo stale > "' + file + '"' })
    expect(blocked.isError).toBe(true)
    const command =
      process.platform === 'win32'
        ? 'Set-Content -Path output.txt -Value ok'
        : 'echo ok > output.txt'
    const run = await bash.execute('shell', { cwd: sourceRoot, command })
    expect(run.isError).toBe(false)
    expect(existsSync(join(checkout, 'output.txt'))).toBe(true)
    expect(existsSync(join(sourceRoot, 'output.txt'))).toBe(false)
    symlinkSync(
      sourceRoot,
      join(checkout, 'link'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await expect(
      write.execute('escape', { path: 'link/notes.txt', content: 'x' })
    ).rejects.toThrow()
    expect(existsSync(file)).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

async function runShell(command: string, timeoutSeconds?: number, progress: ShellProgress[] = []) {
  const commands: string[] = []
  const tools = createPiWorkspaceTools({
    getWorkspaceRoot: () => process.cwd(),
    onShellProgress: (id, update) => {
      expect(id).toBe('test-shell')
      progress.push(update)
    },
    onShellCommand: (callId, label) => {
      expect(callId).toBe('test-shell')
      commands.push(label)
    }
  })
  const bash = tools.find((tool) => tool.name === 'bash')!
  const result = await bash.execute('test-shell', { command, timeoutSeconds })
  const output = result.content.find((block) => block.type === 'text')?.text ?? ''
  return { ...result, output, commands, progress }
}

it.runIf(process.platform === 'win32')(
  'reports the current command, preserving PowerShell output and unexpanded variables',
  async () => {
    const result = await runShell(
      [
        "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
        '$OutputEncoding = New-Object System.Text.UTF8Encoding',
        "$privateValue = 'literal'; Start-Sleep -Milliseconds 180",
        'if ($false) { Write-Output SKIPPED } else { Write-Output $privateValue }',
        "[Console]::Error.Write('stderr 中文')"
      ].join('\n')
    )
    expect(result.commands).toEqual(['Start-Sleep -Milliseconds 180', 'Write-Output $privateValue'])
    expect(result.output).toBe('literal\nstderr 中文')
    expect(result.progress.at(-1)?.outputChars).toBe('literal\r\nstderr 中文'.length)
    expect(result.isError).toBe(false)
  }
)

it('reports a silent running command before completion and stops on cancellation', async () => {
  const controller = new AbortController()
  const commands: string[] = []
  const tools = createPiWorkspaceTools({
    getWorkspaceRoot: () => process.cwd(),
    onShellCommand: (_, command) => {
      commands.push(command)
      if (/sleep/i.test(command)) controller.abort()
    }
  })
  const sleep = process.platform === 'win32' ? 'Start-Sleep -Seconds 10' : 'sleep 10'
  const command = `echo before; ${sleep}; echo unreachable`
  const shell = tools.find((tool) => tool.name === 'bash')!
  const result = await shell.execute('abort', { command }, controller.signal)
  expect(result.details).toEqual({ exitCode: 130, timedOut: false, cancelled: true })
  expect(commands).toEqual(['echo before', sleep])
}, 8000)

it('advertises a bounded timeout in seconds', () => {
  const tools = createPiWorkspaceTools({ getWorkspaceRoot: () => process.cwd() })
  const shell = tools.find((tool) => tool.name === 'bash')!
  expect(shell.parameters).toHaveProperty(
    'properties.timeoutSeconds',
    expect.objectContaining({
      type: 'integer',
      minimum: 1,
      maximum: 3600,
      default: 600
    })
  )
})

it.each([0, -1, 0.5, 3601, Infinity])(
  'rejects invalid timeoutSeconds %s before spawn',
  async (seconds) => {
    const result = await runShell('echo unreachable', seconds)
    expect(result.output).toContain('timeoutSeconds')
    expect(result.isError).toBe(true)
    expect(result.progress).toEqual([])
  }
)

const longSleep = process.platform === 'win32' ? 'Start-Sleep -Seconds 15' : 'sleep 15'

it('starts the clock for silent commands and enforces a short timeout', async () => {
  const result = await runShell(longSleep, 1)
  expect(result.progress).toEqual([
    { startedAt: expect.any(Number), timeoutMs: 1000, outputChars: 0 }
  ])
  expect(result.output).toContain('[命令执行超时：1 秒]')
  expect(result.details).toEqual({ exitCode: 124, timedOut: true })
  expect(result.isError).toBe(true)
})

it('reports live output counts and retains output at the default deadline', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const progress: ShellProgress[] = []
    const running = runShell(`echo before; ${longSleep}; echo unreachable`, undefined, progress)
    expect(progress).toEqual([
      { startedAt: expect.any(Number), timeoutMs: 600_000, outputChars: 0 }
    ])
    await vi.waitFor(() => expect(progress).toHaveLength(2), { timeout: 10_000 })
    vi.advanceTimersByTime(600_000)
    const result = await running
    expect(result.details).toEqual({ exitCode: 124, timedOut: true })
    expect(result.output).toBe('[命令执行超时：600 秒]\nbefore')
    expect(progress[1]).toEqual({
      startedAt: progress[0].startedAt,
      timeoutMs: 600_000,
      outputChars: process.platform === 'win32' ? 'before\r\n'.length : 'before\n'.length,
      lastOutputAt: expect.any(Number)
    })
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('allows longer commands and clears pending timers on success', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const running = runShell('echo completed', 3600)
    vi.advanceTimersByTime(600_001)
    const result = await running
    expect(result.output).toBe('completed')
    expect(result.details).toEqual({ exitCode: 0, timedOut: false })
    expect(result.progress[0].timeoutMs).toBe(3_600_000)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it.each([124, 130])(
  'distinguishes a program exit code %i from cancellation or timeout',
  async (code) => {
    const result = await runShell(`exit ${code}`)
    expect(result.details).toEqual({ exitCode: code, timedOut: false })
    expect(result.isError).toBe(true)
  }
)

it('does not launch a command if it was already cancelled', async () => {
  const onShellProgress = vi.fn()
  const tools = createPiWorkspaceTools({ getWorkspaceRoot: () => process.cwd(), onShellProgress })
  const shell = tools.find((tool) => tool.name === 'bash')!
  const result = await shell.execute('cancel', { command: 'echo unreachable' }, AbortSignal.abort())
  expect(result.details).toEqual({ exitCode: 130, timedOut: false, cancelled: true })
  expect(onShellProgress).not.toHaveBeenCalled()
})

it.runIf(process.platform === 'win32')('末尾悬空的连接符报语法错误，不执行前半段', async () => {
  const result = await runShell("Write-Output 'SHOULD_NOT_RUN' &&")
  expect(result.isError).toBe(true)
  expect(result.output).not.toMatch(/^SHOULD_NOT_RUN$/m)
})

describe('Pi 工作区终端', () => {
  beforeEach(() => {
    if (process.platform !== 'win32') return
    // 模拟仅有 Windows PowerShell 5.1 的环境，避免开发机上的 pwsh 掩盖兼容性问题。
    const dirs = (process.env.PATH ?? '').split(delimiter)
    vi.stubEnv('PATH', dirs.filter((dir) => !existsSync(join(dir, 'pwsh.exe'))).join(delimiter))
  })
  afterEach(() => vi.unstubAllEnvs())

  it.runIf(process.platform === 'win32')('执行 Git 命令链并保留引号中的连接符和中文', async () => {
    const result = await runShell("git --version && echo '中文 && 原样 || 文本' || echo '不应执行'")
    expect(result.output).toMatch(/^git version .*\r?\n中文 && 原样 \|\| 文本$/)
    expect(result.details).toMatchObject({ exitCode: 0 })
    expect(result.isError).toBe(false)
  })

  it.runIf(process.platform === 'win32')('前一条失败时跳过 && 后的命令并报告失败', async () => {
    const result = await runShell("node -e 'console.log(42);process.exitCode=7' && echo '不应执行'")
    expect(result.output).toMatch(/^42$/m)
    expect(result.output).not.toContain('不应执行')
    expect(result.details).toMatchObject({ exitCode: expect.any(Number), timedOut: false })
    expect(result.details).not.toMatchObject({ exitCode: 0 })
    expect(result.isError).toBe(true)
  })

  it.runIf(process.platform === 'win32')('前一条失败时执行 || 后的命令并返回成功', async () => {
    const result = await runShell(
      "node -e 'process.exit(7)' && echo '不应执行' || echo '已恢复' | Select-Object -First 1 # &&"
    )
    expect(result.output).toBe('已恢复')
    expect(result.commands[0]).toContain('node -e')
    expect(result.commands.at(-1)).toContain("echo '已恢复'")
    expect(result.commands.join(' ')).not.toContain('不应执行')
    expect(result.details).toMatchObject({ exitCode: 0 })
    expect(result.isError).toBe(false)
  })

  it.runIf(process.platform === 'win32')('PowerShell 解析错误中的中文可读', async () => {
    const result = await runShell('1 中文语法错误')
    expect(result.isError).toBe(true)
    expect(result.output).toContain('中文语法错误')
    expect(result.output).not.toContain('\uFFFD')
  })

  it.runIf(process.platform !== 'win32')('保留 Bash 原生短路语义', async () => {
    const result = await runShell("false && echo '不应执行' || echo '已恢复'")
    expect(result.commands).toEqual(['false', "echo '已恢复'"])
    expect(result.output).toBe('已恢复')
    expect(result.isError).toBe(false)
  })
})
