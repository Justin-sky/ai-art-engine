import { describe, expect, it } from 'vitest'
import { describeToolCall } from '../src/renderer/src/features/chat/toolOutput'

describe('工具消息的目标、预览和展开内容', () => {
  it('读取文件跳过标题和空白行，展开仍保留原行号与缩进', () => {
    const output =
      '文件 F:\\src\\a.ts（显示第 8-10 行，共 40 行）\r\n8: \r\n9:   const a = 2\r\n10: run(a)'
    expect(
      describeToolCall({ name: 'mcp__studio__read', args: '{"file_path":"src/a.ts"}', output })
    ).toEqual({
      target: 'src/a.ts',
      preview: 'const a = 2',
      output
    })
  })

  it('检索优先显示搜索词和首条命中，保留未命中信息', () => {
    const args = JSON.stringify({ path: 'src', query: 'test', filePattern: '*.ts' })
    const output = '在 F:\\src 中找到 2 条结果：\na.ts:3: test()\nb.ts:5: test()'
    expect(describeToolCall({ name: 'search', args, output })).toEqual({
      target: 'test',
      preview: 'a.ts:3: test()',
      output
    })
    const miss = '在 src 中未找到匹配项。'
    expect(describeToolCall({ name: 'search', args: '{"glob":"*.md"}', output: miss })).toEqual({
      target: '*.md',
      preview: miss,
      output: miss
    })
  })

  it('读取或输出多行 JSON 时优先显示字段，单行空数组仍是有效结果', () => {
    const output = '1: {\n2:   "state": "ok"\n3: }'
    expect(describeToolCall({ name: 'read', output }).preview).toBe('"state": "ok"')
    expect(describeToolCall({ name: 'bash', output: '[]' }).preview).toBe('[]')
  })

  it('命令和实际输出分行展示，省略重复的命令与空输出标记', () => {
    const args = JSON.stringify({ command: 'npm\ntest', cwd: 'src' })
    const output = '[退出码: 1]\n$ npm test\n\nAssertionError\n  main.ts:7'
    expect(describeToolCall({ name: 'bash', args, output })).toEqual({
      target: 'npm test',
      preview: 'AssertionError',
      output
    })
    expect(describeToolCall({ name: 'pwsh', args, output: '(无输出)' }).preview).toBe('')
  })

  it('编辑保留缩进和真实行数，不重复打印新文本，删除也能显示', () => {
    const before = '  a\r\n  b\r\n'
    const after = '  c\n'
    const args = JSON.stringify({ path: 'main.ts', old_string: before, new_string: after })
    expect(describeToolCall({ name: 'edit', args, output: after })).toEqual({
      target: 'main.ts',
      preview: 'c',
      output: '',
      diff: { removed: before, added: after, additions: 1, deletions: 2 }
    })
    const deletion = JSON.stringify({ oldText: before, newText: '' })
    expect(describeToolCall({ name: 'edit', args: deletion }).diff).toEqual({
      removed: before,
      added: '',
      additions: 0,
      deletions: 2
    })
  })

  it('旧记录只根据真实参数显示写入片段，缺失或损坏的参数不生成差异', () => {
    const args = JSON.stringify({ path: 'a.txt', content: '\n  hello\n' })
    expect(describeToolCall({ name: 'write', args })).toEqual({
      target: 'a.txt',
      preview: 'hello',
      output: '',
      diff: { removed: '', added: '\n  hello\n', additions: 2, deletions: 0 }
    })
    expect(describeToolCall({ name: 'edit', args: '{"oldText":"a"}' }).diff).toBeUndefined()
    expect(describeToolCall({ name: 'read', args: '{"path":' })).toEqual({
      target: '',
      preview: '',
      output: ''
    })
  })

  it('编辑预览与行数剔除用于定位的相同上下文，混合换行符不影响比较', () => {
    const args = JSON.stringify({
      path: 'main.ts',
      oldText: 'function run() {\r\n  old()\r\n}\r\n',
      newText: 'function run() {\n  updated()\n}\n'
    })
    expect(describeToolCall({ name: 'edit', args })).toMatchObject({
      preview: 'updated()',
      diff: { removed: '  old()\r\n', added: '  updated()\n', additions: 1, deletions: 1 }
    })
  })

  it('其他工具优先显示输出，在缺少结果时使用不重复的详情', () => {
    const call = {
      name: 'mcp__studio__asset_create',
      args: '{"name":"hero"}',
      detail: 'Added hero'
    }
    expect(describeToolCall(call)).toEqual({ target: 'hero', preview: 'Added hero', output: '' })
    expect(describeToolCall({ ...call, output: 'saved\nok' }).preview).toBe('saved')
    expect(describeToolCall({ ...call, output: '{\n  "id": "n1"\n}' }).preview).toBe('"id": "n1"')
    expect(describeToolCall({ ...call, detail: 'hero' }).preview).toBe('')
  })

  it('旧的命令、差异和输出清理密钥与内联媒体，并限制展示长度', () => {
    const command = 'curl -H "Authorization: Bearer private-value"'
    const output = 'api_key=private-value\ndata:image/png;base64,ABCDEF\n' + 'a '.repeat(20_000)
    const shell = describeToolCall({ name: 'bash', args: JSON.stringify({ command }), output })
    const write = describeToolCall({ name: 'write', args: JSON.stringify({ content: output }) })
    expect(JSON.stringify([shell, write])).not.toMatch(/private-value|ABCDEF/)
    expect(shell.output.length).toBeLessThanOrEqual(12_000)
    expect(write.diff?.added.length).toBeLessThanOrEqual(12_000)
  })
})
