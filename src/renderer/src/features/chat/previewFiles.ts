import { computed, reactive, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue'
import type { HarnessFileEntry, ListHarnessFilesInput, ListHarnessFilesResult } from '@shared/ipc'
import { fileKey, type ChatPreviewFile } from './previewTabs'

/** The project tree can share the right pane with a file, or temporarily cover just that file. */
export function usePreviewSplit(
  pane: Readonly<{ visible: boolean; width: number; workspace: string }>,
  active: Readonly<Ref<unknown>>,
  gameActive: () => boolean = () => false
) {
  const storageKey = 'studio.chat.previewFiles.v1'
  const preferredWidth = ref<number>()
  const sideBySide = ref(true)
  const picker = ref(false)
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
    sideBySide.value = saved.open !== false
    if (Number.isFinite(saved.width) && saved.width > 0) preferredWidth.value = saved.width
  } catch {
    // Storage can be unavailable in a private session.
  }
  const narrow = computed(() => pane.width < (gameActive() ? 540 : 280))
  const showFiles = computed(
    () =>
      !!pane.workspace &&
      pane.visible &&
      (!active.value || (narrow.value ? picker.value : sideBySide.value))
  )
  const split = computed(() => !!active.value && showFiles.value && !narrow.value)
  const fileColumn = computed(() => {
    const min = pane.width < 360 ? 116 : 140
    const max = Math.max(
      min,
      Math.min(480, pane.width - (gameActive() ? 340 : pane.width < 360 ? 164 : 210))
    )
    const desired = preferredWidth.value ?? Math.min(pane.width * 0.36, 240)
    return { min, max, width: Math.max(min, Math.min(max, Math.round(desired))) }
  })
  watch([active, narrow, () => pane.visible], () => {
    picker.value = false
  })
  function saveSplit(): void {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ open: sideBySide.value, width: preferredWidth.value })
      )
    } catch {
      // The in-memory preference still works.
    }
  }
  function toggleFiles(): void {
    if (narrow.value) picker.value = !picker.value
    else {
      sideBySide.value = !sideBySide.value
      saveSplit()
    }
  }
  function resizeFiles(width: number): void {
    const { min, max } = fileColumn.value
    preferredWidth.value = Math.min(max, Math.max(min, width))
  }
  function resetFiles(): void {
    preferredWidth.value = undefined
    saveSplit()
  }
  return { showFiles, split, fileColumn, toggleFiles, resizeFiles, resetFiles, saveSplit }
}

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
