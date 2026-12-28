import { describe, expect, it } from 'vitest'
import { shellCommandLabel, shellStatements } from '../src/shared/shellCommandLabel'
import {
  describeStageAction,
  describeToolAction
} from '../src/renderer/src/features/chat/toolAction'

function tool(name: string, args: Record<string, unknown>) {
  return { name, args: JSON.stringify(args) }
}

describe('shellStatements', () => {
  it('keeps the source intact and optionally splits unquoted pipes for Bash progress', () => {
    const cmd = "set -e; rg 'a;b|c' src | head -n 1 && npm test # private\nnpm run build"
    expect([...shellStatements(cmd)]).toEqual([
      'set -e',
      "rg 'a;b|c' src | head -n 1",
      'npm test',
      'npm run build'
    ])
    expect([...shellStatements(cmd, true)]).toEqual([
      'set -e',
      "rg 'a;b|c' src",
      'head -n 1',
      'npm test',
      'npm run build'
    ])
  })

  it.each(["cat <<'EOF'\nprivate\nEOF", "$body = @'\nprivate\n'@", '<#\nprivate\n#>'])(
    'never treats ambiguous multiline data as a command',
    (source) => {
      expect([...shellStatements('set -e\n' + source, true)]).toEqual(['set -e'])
    }
  )
})

describe('describeToolAction', () => {
  it.each([
    ['cd "D:\\demo dir"; npm test', 'npm test'],
    ["cd 'demo;dir' && npm run build", 'npm run build'],
    ['Set-Location -LiteralPath "D:\\demo"; Get-ChildItem', 'Get-ChildItem'],
    ['cd ./demo\npython -c "\nprint(123)\n"', 'python -c …'],
    ['cd ./demo; node -e "console.log(123)"', 'node -e …'],
    ['cd ./demo', 'cd ./demo'],
    ['cd ./demo; # no other work', 'cd ./demo'],
    ['cd ./demo; cat <<EOF\nprivate\nEOF', '']
  ])('labels the command after directory setup in %s', (command, expected) => {
    expect(shellCommandLabel(command)).toBe(expected)
  })

  it('keeps the live shell matcher on real statements only', () => {
    const command = 'cd ./demo; python -c "\nprivate\n"'
    expect([...shellStatements(command, true)]).toEqual(['cd ./demo'])
    expect(shellCommandLabel(command)).toBe('python -c …')
  })

  it('distinguishes two different calls that start in the same directory', () => {
    const failed = {
      ...tool('bash', { command: 'cd "demo"; python -c "\nprivate\n"' }),
      state: 'error' as const,
      output: '[退出码: 1]\n  File "<string>", line 2\nSyntaxError: private text'
    }
    const succeeded = {
      ...tool('bash', { command: 'cd "demo"; python test.py' }),
      state: 'done' as const
    }
    const action = describeStageAction(failed, false)
    expect(action.label).toBe('语法错误 · 退出码 1 · python -c …')
    expect(action.title).toBe(action.label)
    expect(describeStageAction(succeeded, false).label).toBe('已执行 python test.py')
    expect(describeToolAction(failed, true).label).toBe('Syntax error · Exit code 1 · python -c …')
    expect(describeToolAction({ ...failed, shellTermination: 'cancelled' }, true).label).toBe(
      'Cancelled python -c …'
    )
  })

  it.each([
    ['[退出码: 1]\r\nModuleNotFoundError: private', 'Module not found · Exit code 1'],
    ['[退出码: 1]\nPermissionError: private', 'Permission denied · Exit code 1'],
    ['[退出码: 1]\nFileNotFoundError: private', 'File or directory not found · Exit code 1'],
    ['[退出码: 124]\nprivate', 'Operation failed · Exit code 124'],
    ['private\n[退出码: 1]\nSyntaxError: private', 'Operation failed']
  ])('uses only known categories and the leading executor status', (output, expected) => {
    const call = { ...tool('bash', { command: 'npm test' }), state: 'error' as const, output }
    const result = describeToolAction(call, true)
    expect(result.label.startsWith(expected)).toBe(true)
    expect(result.title).not.toMatch(/private|timed out/)
  })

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

  it.each([
    ["$ErrorActionPreference = 'Stop';\r\ngit status -s\r\nnpm test", 'git status -s'],
    ['# bootstrap\n$ErrorActionPreference="Stop"; npm test; npm run build', 'npm test'],
    [
      '$ProgressPreference = "SilentlyContinue"; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; git status',
      'git status'
    ],
    [
      '[Console]::InputEncoding=[Console]::OutputEncoding=$OutputEncoding=[Text.UTF8Encoding]::new($false)\nSet-StrictMode -Version Latest\r$files = rg --files src',
      'rg --files src'
    ],
    [
      'chcp 65001 > $null; $x = Get-Content -Path "C:\\a;b\\demo.cs" # ignored',
      'Get-Content -Path "C:\\a;b\\demo.cs"'
    ],
    ['#!/bin/bash\nset -euo pipefail # setup; hidden\nnpm run test && git status', 'npm run test'],
    ['set -e; set -o pipefail; rg "a;b && c # d" src || echo missing', 'rg "a;b && c # d" src']
  ])('uses the first command after shell setup in %s', (command, target) => {
    const item = tool('bash', { command })
    expect(describeToolAction(item, false)).toEqual({
      label: '正在执行 ' + target,
      title: '正在执行 ' + target
    })
    expect(describeStageAction({ ...item, state: 'done' }, true)).toEqual({
      kind: 'shell',
      label: 'Ran ' + target,
      title: 'Ran ' + target
    })
  })

  it('shows the active statement independently of the original tool args', () => {
    const item = tool('powershell', {
      cmd: "$ErrorActionPreference='Stop'; npm test; npm run build"
    })
    const current = { ...item, activeCommand: 'npm run build' }
    expect(describeToolAction(current, true).label).toBe('Running npm run build')
    expect(describeToolAction({ ...current, state: 'error' }, false).label).toBe(
      '操作失败 npm run build'
    )
    expect(describeToolAction({ ...current, activeCommand: ' ' }, true).label).toBe(
      'Running npm test'
    )
    expect(current.args).toBe(item.args)
  })

  it.each([
    "$ErrorActionPreference = 'Stop';",
    'set -eu\n# private comment',
    "$value = 'private; git status'\nbody",
    "$env:UNRELATED = 'private'",
    "$body = @'\nprivate\n'@",
    "printf 'multiline\nprivate'"
  ])('uses a generic shell label for setup or opaque code', (command) => {
    const item = tool('pwsh', { command })
    expect(shellCommandLabel(command)).toBe('')
    expect(describeToolAction(item, true)).toEqual({
      label: 'Running terminal command',
      title: 'Running terminal command'
    })
    expect(describeToolAction(item, false).label).toContain('终端命令')
  })

  it.each([
    'node -e "console.log(\'private\')"',
    'node -e"console.log(\'private\')"',
    'python -c "print(\'private\')"',
    'bash -lc "printf private"',
    'curl --data "private body"',
    'curl --user admin:private',
    'curl -H "Authorization: Custom private"',
    'curl --cookie "id=private"',
    'curl --token private https://user:private@example.org/path?q=private',
    'Invoke-RestMethod -Headers @{ Custom = "private" }',
    'Get-ChildItem | ForEach-Object { Write-Output "private" }'
  ])('redacts inline code and credentials in both source and live summaries', (command) => {
    const raw = "$ErrorActionPreference = 'Stop';\n" + command
    const label = shellCommandLabel(raw)
    expect(label).not.toMatch(/private|body|ErrorActionPreference/)
    expect(shellCommandLabel(label)).toBe(label)
    const item = tool('exec_command', { cmd: raw })
    const active = describeToolAction({ ...item, activeCommand: command }, true)
    expect(active).toEqual(describeToolAction(item, true))
    expect(active.title).toBe('Running ' + label)
    expect(active.label).toBe(active.title)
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
