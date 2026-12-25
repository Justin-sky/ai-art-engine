import { describe, expect, it } from 'vitest'
import { formatPiToolOutput, shellTermination } from '../src/main/agent/piToolOutput'
import { sanitizeToolCardText, stringifyToolCardArgs } from '../src/shared/piToolCard'

function toolResult(text: string) {
  return { content: [{ type: 'text', text }] }
}

describe('Pi 工具卡片输出', () => {
  it('forwards only explicit shell timeout or cancellation flags', () => {
    expect(shellTermination('bash', { timedOut: true })).toBe('timeout')
    expect(shellTermination('bash', { cancelled: true })).toBe('cancelled')
    expect(shellTermination('bash', { exitCode: 124 })).toBeUndefined()
    expect(shellTermination('bash', { exitCode: 130 })).toBeUndefined()
    expect(shellTermination('other', { timedOut: true })).toBeUndefined()
  })
  it('保留读取行号、搜索命中和终端错误尾部，清理颜色码并限制长度', () => {
    const read = '文件 src/a.ts（显示第 1-2 行，共 2 行）\n1: const a = 1\n2:   return a'
    expect(formatPiToolOutput('read', toolResult(read))).toBe(read)
    const hit = '在 src 中找到 1 条结果：\na.ts:2:   return a'
    expect(formatPiToolOutput('search', toolResult(hit))).toBe(hit)
    const log = '[退出码: 1]\n' + '正在检查 index.ts\n'.repeat(2_000) + '\x1b[31m测试失败\x1b[0m'
    const output = formatPiToolOutput('bash', toolResult(log))!
    expect(output.length).toBeLessThanOrEqual(12_000)
    expect(output.startsWith('[退出码: 1]')).toBe(true)
    expect(output.endsWith('测试失败')).toBe(true)
    expect(output).not.toContain('\x1b')
  })

  it('写入和编辑只展示真实执行结果，出错时保留原因', () => {
    const write = toolResult('{"ok":true,"path":"a.ts","bytes":0}')
    const edit = toolResult('{"ok":true,"path":"a.ts","replacements":3}')
    expect(formatPiToolOutput('write', write)).toBe('已写入 0 字节')
    expect(formatPiToolOutput('edit', edit)).toBe('已替换 3 处')
    expect(formatPiToolOutput('edit', toolResult('未找到匹配行'))).toBe('未找到匹配行')
  })

  it('持续进度卡直接展示本轮摘要', () => {
    const payload = JSON.stringify({
      ok: true,
      goal: { id: 'test', objective: '检查工程', summary: '已通过类型检查' }
    })
    expect(formatPiToolOutput('goal_manage', toolResult(payload))).toBe('已通过类型检查')
  })

  it('只合并可见文本，不回传原始详情、图片与思考过程', () => {
    const result = {
      content: [
        { type: 'image', data: 'private-image' },
        { type: 'thinking', text: 'private-thinking' },
        { type: 'text', text: '{"result":"已完成","subagentSessionId":"id"}' },
        { type: 'text', text: '第二段' }
      ],
      details: { apiKey: 'private-key' }
    }
    expect(formatPiToolOutput('spawn_subagent', result)).toBe('已完成\n第二段')
    expect(
      formatPiToolOutput('render_svg', { content: result.content.slice(0, 2) })
    ).toBeUndefined()
    expect(formatPiToolOutput('test', toolResult('{"ok":true}'))).toBeUndefined()
  })

  it('展示通用 MCP 数据时隐藏深层凭据与推理字段', () => {
    const text = JSON.stringify({
      projectName: '演示工程',
      nested: { password: 'private-pwd', api_key: 'private-key', assetCount: 7 },
      reasoning_content: 'private-reasoning',
      imageBase64: 'private-image'
    })
    const output = formatPiToolOutput('app_status', toolResult(text))
    expect(output?.split('\n')[0]).toBe('projectName = 演示工程')
    expect(output).toContain('7')
    expect(output).not.toContain('private-')
  })

  it('脱敏展示副本，保留编辑差异所需的格式，不修改执行参数', () => {
    const args = {
      path: 'a.ts',
      oldText: '  old()\n',
      newText: '  updated()\n',
      headers: { Authorization: 'Bearer private-value' },
      token: 'private-token'
    }
    const card = stringifyToolCardArgs(args)
    expect(JSON.parse(card)).toMatchObject({ oldText: args.oldText, newText: args.newText })
    expect(card).not.toContain('private-')
    expect(args.token).toBe('private-token')
    const raw =
      '2: KEY_TOKEN="private key"\nAuthorization: Bearer private-token\n' +
      'curl --api-key private-value\n' +
      '3: data:image/png;base64,QUJD\n' +
      'A'.repeat(1024)
    const safe = sanitizeToolCardText(raw)
    expect(safe).not.toMatch(/private|QUJD|A{32}/)
    expect(safe.split('\n')).toHaveLength(5)
  })
})
