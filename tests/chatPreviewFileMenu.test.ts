import { describe, expect, it } from 'vitest'
import { fileMenuActions, fileMenuPath } from '@renderer/features/chat/previewFileMenu'

describe('project file tree context menu', () => {
  it('reveals or previews files, including filtered results, without launching them', () => {
    const entry = { name: 'Build.exe', path: 'bin/Build.exe', isDirectory: false }
    expect(fileMenuActions(entry)).toEqual(['reveal', 'preview', 'copyAbsolute', 'copyRelative'])
    expect(fileMenuPath('F:\\Project', entry.path, true)).toBe('bin/Build.exe')
  })

  it('offers directory navigation and refreshes the root without expanding it', () => {
    const dir = { name: 'UI', path: 'src/UI', isDirectory: true }
    expect(fileMenuActions(dir)).toEqual(['openFolder', 'expand', 'copyAbsolute', 'copyRelative'])
    expect(fileMenuActions({ ...dir, expanded: true })[1]).toBe('collapse')
    expect(fileMenuActions({ ...dir, path: '' })).toEqual([
      'openFolder',
      'refresh',
      'copyAbsolute',
      'copyRelative'
    ])
    expect(fileMenuPath('C:\\', '', false)).toBe('C:\\')
    expect(fileMenuPath('/studio', '', true)).toBe('.')
  })

  it.each([
    ['D:\\Art Files\\', 'D:\\Art Files\\src\\UI\\Button.cs'],
    ['\\\\host\\share', '\\\\host\\share\\src\\UI\\Button.cs'],
    ['/', '/src/UI/Button.cs'],
    ['/Users/Studio/', '/Users/Studio/src/UI/Button.cs']
  ])('copies an absolute path under %s without changing case', (workspace, expected) => {
    expect(fileMenuPath(workspace, 'src/UI/Button.cs', false)).toBe(expected)
  })
})
