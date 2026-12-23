import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPiWorkspaceTools } from '../src/main/agent/piWorkspaceTools'

async function runShell(command: string, timeoutMs?: number) {
  const commands: string[] = []
  const tools = createPiWorkspaceTools({
    getWorkspaceRoot: () => process.cwd(),
    onShellCommand: (callId, label) => {
      expect(callId).toBe('test-shell')
      commands.push(label)
    }
  })
  const bash = tools.find((tool) => tool.name === 'bash')!
  const result = await bash.execute('test-shell', { command, timeoutMs })
  const output = result.content.find((block) => block.type === 'text')?.text ?? ''
  return { ...result, output, commands }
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
  const result = await shell.execute('abort', { command, timeoutMs: 4500 }, controller.signal)
  expect(result.details).toMatchObject({ exitCode: 130, timedOut: false })
  expect(commands).toEqual(['echo before', sleep])
}, 8000)

it('实际执行时仍遵守显式指定的短超时', async () => {
  const result = await runShell(
    process.platform === 'win32' ? 'Start-Sleep -Seconds 10' : 'sleep 10',
    1000
  )
  expect(result.details).toMatchObject({ exitCode: 124, timedOut: true })
  expect(result.isError).toBe(true)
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
