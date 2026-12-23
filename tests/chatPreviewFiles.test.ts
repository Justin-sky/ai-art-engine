import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ListHarnessFilesInput, ListHarnessFilesResult } from '@shared/ipc'
import { usePreviewFiles } from '@renderer/features/chat/previewFiles'
import type { ChatPreviewFile } from '@renderer/features/chat/previewTabs'

const workspace = 'F:\\Art'
const listing = (...paths: string[]): ListHarnessFilesResult => ({
  ok: true,
  entries: paths.map((p) => {
    const path = p.replace(/\/$/, '')
    return { name: path.split('/').at(-1)!, path, isDirectory: p.endsWith('/') }
  })
})
const scopes: ReturnType<typeof effectScope>[] = []
function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const active = ref<ChatPreviewFile>()
  const list = vi.fn(async ({ directory }: ListHarnessFilesInput) => {
    if (!directory) return listing('Art/', 'src/', 'note.md')
    if (directory === 'src') return listing('src/UI/')
    if (directory === 'src/UI') return listing('src/UI/Button.cs')
    return listing()
  })
  const tree = scope.run(() => usePreviewFiles(workspace, () => active.value, list))!
  const entries = () => tree.rows.value.flatMap((row) => ('entry' in row ? [row.entry.path] : []))
  return { ...tree, active, list, entries, scope }
}

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop()
  vi.useRealTimers()
})

describe('chat project browser', () => {
  it('only loads expanded directories and follows the resolved file across tabs', async () => {
    const tree = setup()
    await vi.waitFor(() => expect(tree.entries()).toEqual(['Art', 'src', 'note.md']))
    expect(tree.list).toHaveBeenCalledOnce()
    tree.active.value = { path: 'f:\\ART\\src\\ui\\Button.cs' }
    await vi.waitFor(() => expect(tree.entries()).toContain('src/UI/Button.cs'))
    expect(tree.list.mock.calls.map(([input]) => input.directory)).toEqual(['', 'src', 'src/UI'])
    expect(tree.rows.value.find((row) => 'entry' in row && row.selected)).toMatchObject({
      entry: { path: 'src/UI/Button.cs' }
    })
    tree.toggle('src')
    expect(tree.entries()).not.toContain('src/UI/Button.cs')
    tree.toggle('src')
    expect(tree.entries()).toContain('src/UI/Button.cs')
    tree.active.value = { workspace, path: 'note.md' }
    await nextTick()
    expect(tree.rows.value.at(-1)).toMatchObject({ selected: true })
    tree.active.value = { path: 'F:/Art2/src/UI/Button.cs' }
    await nextTick()
    expect(tree.rows.value.some((row) => 'entry' in row && row.selected)).toBe(false)
    expect(tree.list).toHaveBeenCalledTimes(3)
  })

  it('debounces recursive filters, ignores old responses and restores the directory view', async () => {
    const tree = setup()
    tree.toggle('Art')
    await vi.waitFor(() => expect(tree.rows.value[1]).toMatchObject({ status: 'empty' }))
    vi.useFakeTimers()
    const slow = Promise.withResolvers<ListHarnessFilesResult>()
    tree.list.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(listing('src/UI/Button.cs'))
    tree.filter.value = 'b'
    await nextTick()
    await vi.advanceTimersByTimeAsync(100)
    tree.filter.value = ' bu '
    await nextTick()
    await vi.advanceTimersByTimeAsync(250)
    tree.filter.value = 'Button'
    await nextTick()
    await vi.advanceTimersByTimeAsync(250)
    expect(tree.list.mock.calls.slice(2)).toEqual([
      [{ workspace, query: 'bu' }],
      [{ workspace, query: 'Button' }]
    ])
    slow.resolve(listing('old.cs'))
    await vi.advanceTimersByTimeAsync(0)
    expect(tree.entries()).toEqual(['src/UI/Button.cs'])
    tree.filter.value = ''
    await nextTick()
    expect(tree.rows.value[1]).toMatchObject({ status: 'empty' })
  })

  it('allows retry and prevents an old directory response from replacing refreshed data', async () => {
    const tree = setup()
    await vi.waitFor(() => expect(tree.entries()).toContain('src'))
    const slow = Promise.withResolvers<ListHarnessFilesResult>()
    tree.list
      .mockReturnValueOnce(slow.promise)
      .mockRejectedValueOnce(new Error('busy'))
      .mockResolvedValueOnce({ ...listing('new.txt'), truncated: true })
    tree.refresh()
    await nextTick()
    tree.refresh()
    await vi.waitFor(() => expect(tree.rows.value[0]).toMatchObject({ status: 'failed' }))
    tree.refresh()
    await vi.waitFor(() => expect(tree.entries()).toEqual(['new.txt']))
    slow.resolve(listing('old.txt'))
    await slow.promise
    await nextTick()
    expect(tree.entries()).toEqual(['new.txt'])
    expect(tree.rows.value.at(-1)).toMatchObject({ status: 'partial' })
  })
})
