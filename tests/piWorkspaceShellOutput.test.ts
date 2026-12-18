import { describe, expect, it } from 'vitest'
import { createShellOutputBuffer, resolveShellTimeoutMs } from '../src/main/agent/piShellOutput'

describe('Pi 工作区终端超时与输出', () => {
  it('默认等待 10 分钟，并将指定超时限制在 1 秒至 10 分钟之间', () => {
    expect(resolveShellTimeoutMs(undefined)).toBe(600_000)
    expect(resolveShellTimeoutMs(120_000)).toBe(120_000)
    expect(resolveShellTimeoutMs(500)).toBe(1_000)
    expect(resolveShellTimeoutMs(900_000)).toBe(600_000)
  })

  it('清除完整和跨分片的 ANSI 颜色码，保留中文与普通方括号', () => {
    const output = createShellOutputBuffer(256)
    output.append('Prettier\n\x1b[1;3')
    output.append('3m[warn]\x1b[0m 中文.ts')
    expect(output.text()).toBe('Prettier\n[warn] 中文.ts')
  })

  it('长日志达到上限后仍保留开头和最后写入的错误', () => {
    const output = createShellOutputBuffer(256)
    output.append('开始检查\n')
    output.append('src/index.ts\n'.repeat(200))
    output.append('检查失败')

    const text = output.text()
    expect(text.length).toBeLessThanOrEqual(256)
    expect(text.startsWith('开始检查')).toBe(true)
    expect(text.endsWith('检查失败')).toBe(true)
  })
})
