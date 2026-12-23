import { computed, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import type { HarnessFileEntry, ListHarnessFilesInput, ListHarnessFilesResult } from '@shared/ipc'
import { fileKey, type ChatPreviewFile } from './previewTabs'

type ListFiles = (input: ListHarnessFilesInput) => Promise<ListHarnessFilesResult>
type Row =
  | { depth: number; entry: HarnessFileEntry; selected: boolean; expanded?: boolean }
  | {
      depth: number
      status: 'loading' | 'empty' | 'noMatches' | 'failed' | 'partial'
      path: string
    }

/** Each mounted tree belongs to one session and one explicit project root. */
export function usePreviewFiles(
  workspace: string,
  activeFile: () => ChatPreviewFile | undefined,
  list: ListFiles
) {
  const filter = ref('')
  const query = computed(() => filter.value.trim())
  const matches = shallowRef<ListHarnessFilesResult>()
  const directories = shallowReactive(new Map<string, ListHarnessFilesResult>())
  const pending = new Map<string, Promise<ListHarnessFilesResult>>()
  const expanded = reactive(new Set<string>())
  const revision = ref(0)
  const selected = computed(() => {
    const file = activeFile()
    return file ? fileKey(file) : ''
  })
  const key = (path: string) => fileKey({ workspace, path })

  async function read(input: ListHarnessFilesInput): Promise<ListHarnessFilesResult> {
    try {
      return await list(input)
    } catch {
      return { ok: false, entries: [] }
    }
  }

  function load(path: string) {
    const cached = directories.get(path)
    if (cached) return Promise.resolve(cached)
    const inFlight = pending.get(path)
    if (inFlight) return inFlight
    const request = read({ workspace, directory: path }).then((result) => {
      if (pending.get(path) === request) {
        pending.delete(path)
        directories.set(path, result)
      }
      return result
    })
    pending.set(path, request)
    return request
  }

  function toggle(path: string): void {
    if (expanded.delete(path)) return
    expanded.add(path)
    if (directories.get(path)?.ok === false) directories.delete(path)
    void load(path)
  }

  function refresh(): void {
    pending.clear()
    directories.clear()
    expanded.clear()
    revision.value++
  }

  watch([query, revision], ([value], _, onCleanup) => {
    matches.value = undefined
    if (!value) return
    let current = true
    const timer = setTimeout(async () => {
      const result = await read({ workspace, query: value })
      if (current) matches.value = result
    }, 250)
    onCleanup(() => {
      current = false
      clearTimeout(timer)
    })
  })

  // Walk only real directory entries. An unresolved chat citation or an attachment
  // outside this project must never be used as a directory to enumerate.
  watch(
    [selected, query, revision],
    async ([target, search], _, onCleanup) => {
      if (search) return
      let current = true
      onCleanup(() => {
        current = false
      })
      let dir = await load('')
      while (current && target && dir.ok) {
        const parent = dir.entries.find(
          (entry) => entry.isDirectory && target.startsWith(key(entry.path) + '/')
        )
        if (!parent) break
        expanded.add(parent.path)
        dir = await load(parent.path)
      }
    },
    { immediate: true }
  )

  const rows = computed(() => {
    const result: Row[] = []
    function append(path: string, depth: number, listing?: ListHarnessFilesResult): void {
      if (!listing || !listing.ok) {
        result.push({ depth, path, status: listing ? 'failed' : 'loading' })
        return
      }
      for (const entry of listing.entries) {
        const open = entry.isDirectory ? expanded.has(entry.path) : undefined
        result.push({
          depth,
          entry,
          selected: !entry.isDirectory && selected.value === key(entry.path),
          expanded: open
        })
        if (open) append(entry.path, depth + 1, directories.get(entry.path))
      }
      if (listing.truncated) result.push({ depth, path, status: 'partial' })
      else if (!listing.entries.length)
        result.push({ depth, path, status: query.value ? 'noMatches' : 'empty' })
    }
    append('', 0, query.value ? matches.value : directories.get(''))
    return result
  })
  return { rows, filter, query, selected, toggle, refresh }
}
