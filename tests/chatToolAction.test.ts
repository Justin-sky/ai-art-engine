import { describe, expect, it } from 'vitest'
import {
  describeStageAction,
  describeToolAction
} from '../src/renderer/src/features/chat/toolAction'

function tool(name: string, args: Record<string, unknown>) {
  return { name, args: JSON.stringify(args) }
}

describe('describeToolAction', () => {
  it('links completed local files only and labels remote staged edits accurately', () => {
    const read = { ...tool('read', { path: 'src/demo.ts' }), state: 'done' as const }
    expect(describeStageAction(read, false).path).toBe('src/demo.ts')
    expect(describeStageAction({ ...read, state: 'error' }, false).path).toBeUndefined()
    expect(describeStageAction({ ...read, id: 'remote-rsi:1' }, false).path).toBeUndefined()
    for (const id of ['rsi:2', 'remote-rsi:2']) {
      const staged = describeStageAction({ ...read, id, name: 'edit' }, false)
      expect(staged.label).toContain('已暂存候选修改')
      expect(staged.path).toBeUndefined()
    }
  })
  it('marks the last finished operation and distinguishes unapproved candidate edits', () => {
    const read = { ...tool('read', { path: 'src/demo.ts' }), state: 'done' as const }
    expect(describeToolAction(read, false).label).toBe('已读取 demo.ts')
    expect(describeToolAction(read, true).label).toBe('Read demo.ts')
    expect(describeToolAction({ ...read, state: 'error' }, false).label).toBe('操作失败 demo.ts')
    const edit = { ...read, name: 'edit' }
    expect(describeToolAction(edit, false).label).toBe('已修改 demo.ts')
    const staged = { ...edit, id: 'rsi:test' }
    expect(describeToolAction(staged, false).label).toBe('已暂存候选修改 demo.ts')
    expect(describeToolAction({ ...staged, state: 'start' }, false).label).toBe(
      '正在修改候选文件 demo.ts'
    )
    expect(describeToolAction({ ...staged, name: 'write' }, true).label).toBe(
      'Staged candidate change demo.ts'
    )
  })
  it('uses the basename in the label and the full Windows path in the title', () => {
    const path = 'C:\\Source\\RemoteService.cs'
    const read = tool('read', { path, offset: 120 })
    expect(describeToolAction(read, false)).toEqual({
      label: '正在读取 RemoteService.cs',
      title: '正在读取 ' + path
    })
    expect(describeToolAction(read, true, true).label).toBe('Preparing to read RemoteService.cs')
  })

  it.each([
    ['readFile', { filePath: 'src/a.ts' }, '读取 a.ts', 'Reading a.ts'],
    [
      'edit',
      { path: 'src/ResourceManager.cs', oldText: 'before', newText: 'after' },
      '修改 ResourceManager.cs',
      'Editing ResourceManager.cs'
    ],
    ['write', { file_path: 'src/b.ts', content: 'body' }, '写入 b.ts', 'Writing b.ts'],
    [
      'search',
      { query: 'getId', path: 'src', filePattern: '*.cs' },
      '搜索 getId',
      'Searching getId'
    ],
    ['grep', { pattern: 'new.*' }, '搜索 new.*', 'Searching new.*'],
    ['glob', { filePattern: '*.js' }, '搜索 *.js', 'Searching *.js'],
    ['str_replace_editor', { command: 'view', path: 'a' }, '读取 a', 'Reading a'],
    ['str_replace_editor', { command: 'create', path: 'b' }, '写入 b', 'Writing b'],
    ['mcp__filesystem__read_file', { file_path: 'docs/a.md' }, '读取 a.md', 'Reading a.md'],
    ['mcp__studio__asset_read_file', { relativePath: 'file/a.png' }, '读取 a.png', 'Reading a.png'],
    ['mcp__studio__asset_write_text', { assetId: 'doc1' }, '写入 doc1', 'Writing doc1']
  ] as const)('uses the operation and target for %s', (name, args, zh, en) => {
    const current = tool(name, args)
    expect(describeToolAction(current, false).label).toBe('正在' + zh)
    expect(describeToolAction(current, false, true).label).toBe('准备' + zh)
    expect(describeToolAction(current, true).label).toBe(en)
  })

  it('keeps commands and non-file MCP actions separate from file previews', () => {
    expect(describeToolAction(tool('bash', { command: 'npm test' }), false, true).label).toBe(
      '正在执行 npm test'
    )
    expect(describeToolAction(tool('pwsh', { cmd: 'npm test' }), true).label).toBe(
      'Running npm test'
    )
    expect(describeToolAction(tool('web_search', { query: 'weather' }), false, true).label).toBe(
      '正在联网搜索 weather'
    )
    const asset = tool('mcp__studio__asset_create', { name: 'hero', content: 'body' })
    expect(describeToolAction(asset, false, true).label).toBe('正在新建资产 hero')
    expect(describeToolAction(asset, true).label).toBe('Running Create Asset hero')
    for (const name of ['生成图片', '正在生成图片']) {
      expect(describeToolAction({ name }, false).label).toBe('正在生成图片')
    }
  })

  it('never falls back to reasoning, file contents, results or step descriptions', () => {
    for (const args of [undefined, '{', JSON.stringify({ content: 'body', thinking: 'private' })]) {
      const current = { name: 'read', args, detail: 'result', steps: ['step'], output: 'output' }
      expect(describeToolAction(current, false)).toEqual({
        label: '正在读取文件',
        title: '正在读取文件'
      })
      expect(describeToolAction(current, true).label).toBe('Reading file')
    }
  })

  it('redacts secrets, media, URL authentication and multiline command bodies on both surfaces', () => {
    const url = 'https://user:private@example.org/docs?key=private#fragment'
    const command = 'curl --token private ' + url + ' data:image/png;base64,AAABBB\nbody'
    const result = describeToolAction(tool('shell', { command }), false)
    for (const text of [result.label, result.title]) {
      expect(text).toContain('https://example.org/docs')
      expect(text).not.toMatch(/private|user:|fragment|AAABBB|body|\n/)
    }
    expect(describeToolAction(tool('web_fetch', { url }), false).label).toBe(
      '正在读取网页 https://example.org/docs'
    )
  })

  it('keeps longer single-line targets in the tooltip', () => {
    const command = 'npm test ' + 'test.ts '.repeat(30).trim()
    const result = describeToolAction(tool('bash', { command }), true)
    expect(result.label.length).toBeLessThanOrEqual(120)
    expect(result.title).toBe('Running ' + command)
  })

  it('does not expose inline request bodies or credentials', () => {
    for (const command of ['curl --user admin:secret', 'curl -d "private text"']) {
      const result = describeToolAction(tool('bash', { command }), true)
      expect(result.title).toMatch(/^Running curl (?:--user|-d) …$/)
      expect(result.label).toBe(result.title)
    }
  })
})
