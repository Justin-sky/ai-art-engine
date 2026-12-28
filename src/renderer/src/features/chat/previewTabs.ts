import { shallowReactive, shallowRef } from 'vue'
import { renderChatMarkdown } from '@shared/chatMarkdown'
import type { AssetInfo } from '@shared/domain'
import type { GitChangeFile } from '@shared/git'
import type { OpenHarnessFileResult } from '@shared/ipc'
import { MODEL_FILE_EXTENSIONS } from '@shared/mediaFileExtensions'

export interface ChatPreviewFile {
  path: string
  workspace?: string
  /** One-based, inclusive. A range opens the source even for Markdown. */
  range?: { start: number; end: number }
}

export interface ChatPreviewChanges {
  id: string
  workspace: string
  files: GitChangeFile[]
  at: number
  branch?: string
}

interface ProjectModel {
  ok: true
  kind: 'model'
  absPath: string
  relativePath: string
}

type PreviewResult = OpenHarnessFileResult | ProjectModel
type Content =
  | { kind: 'game' }
  | { kind: 'workflow' }
  | { kind: 'changes'; review: ChatPreviewChanges }
  | { kind: 'loading' }
  | { kind: 'failed'; error?: string }
  | { kind: 'matches'; paths: string[] }
  | { kind: 'image' | 'video' | 'audio'; url: string }
  | { kind: 'markdown' | 'text'; text: string }
  | ProjectModel

interface PreviewTab {
  requestId: number
  key: string
  file: ChatPreviewFile
  name: string
  content: Content
}

export function fileKey({ path, workspace }: ChatPreviewFile): string {
  const value = path.replace(/\\/g, '/')
  const base = workspace ? workspace.replace(/\\/g, '/').replace(/\/+$/, '') + '/' : ''
  const full = /^(?:[a-z]:)?\//i.test(value) ? value : base + value.replace(/^(?:\.\/)+/, '')
  return /^(?:[a-z]:\/|\/\/)/i.test(full) ? full.toLowerCase() : full
}

/** 主进程校验真实路径后，ModelPreview 只接受当前 Studio 工程已登记的相对路径。 */
export function resolvePreviewModel(
  result: OpenHarnessFileResult,
  root: string | null,
  assets: readonly Pick<AssetInfo, 'type' | 'relativePath'>[]
): ProjectModel | undefined {
  const { absPath } = result
  if (!result.ok || result.kind !== 'binary' || !root || !absPath) return
  if (!MODEL_FILE_EXTENSIONS.some((ext) => absPath.toLowerCase().endsWith(`.${ext}`))) return
  const key = fileKey({ path: absPath })
  const asset = assets.find(
    ({ type, relativePath }) =>
      (type === 'model' || type === 'model3d') &&
      !/^(?:[a-z]+:|[/\\])|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(relativePath) &&
      fileKey({ path: relativePath, workspace: root }) === key
  )
  if (!asset) return
  return { ok: true, kind: 'model', absPath, relativePath: asset.relativePath }
}

function previewContent(result: PreviewResult): Content {
  if (!result.ok) {
    const paths = result.matches?.filter(
      (path) =>
        path.trim() === path &&
        !/[:\\\0\r\n]/.test(path) &&
        path.split('/').every((part) => part && part !== '.' && part !== '..')
    )
    if (paths?.length) return { kind: 'matches', paths }
    return { kind: 'failed', error: result.error }
  }
  if (!result.absPath) return { kind: 'failed' }
  const { kind } = result
  if (kind === 'model') return result
  if (
    (kind === 'image' || kind === 'audio' || kind === 'video') &&
    result.mediaUrl?.startsWith('studio-media://')
  ) {
    return { kind, url: result.mediaUrl }
  }
  if (
    (kind === 'text' || kind === 'html' || kind === 'markdown') &&
    typeof result.content === 'string'
  ) {
    return { kind: kind === 'markdown' ? 'markdown' : 'text', text: result.content }
  }
  return { kind: 'failed' }
}

/** 大文档及解析异常降级为纯文本，避免阻塞对话渲染。 */
export function previewMarkdown(text: string, copyCode: string): string {
  if (text.length > 256_000) return ''
  try {
    return renderChatMarkdown(text, { copyCode })
  } catch {
    return ''
  }
}

export const PREVIEW_LINE_HEIGHT = 20

/** Only mount the visible source lines. Scale the scrollbar for files taller than Chromium can lay out. */
export function createPreviewSource(text: string, range?: ChatPreviewFile['range']) {
  if (!text || (range && (!Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end))))
    return
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const count = lines.length
  const start = range ? Math.max(1, Math.min(count, range.start)) : 0
  const end = range ? Math.max(start, Math.min(count, range.end)) : 0
  const lineHeight = PREVIEW_LINE_HEIGHT
  const fullHeight = count * lineHeight
  const height = Math.min(fullHeight, 16_000_000)
  const scale = (view: number) =>
    height === fullHeight ? 1 : (fullHeight - view) / (height - view)
  const label = start === end ? 'L' + start : 'L' + start + '–L' + end

  return {
    lines,
    height,
    digits: String(count).length,
    label: !range ? '' : range.start > count ? 'L' + range.start + ' → ' + label : label,
    targetTop(view: number): number {
      const top = ((start - 1) * lineHeight - view / 3) / scale(view)
      return Math.max(0, Math.min(height - view, Math.round(top)))
    },
    visibleLines(scrollTop: number, view: number) {
      const top = Math.max(0, Math.min(height - view, scrollTop))
      const offset = top * scale(view)
      const first = Math.max(0, Math.floor(offset / lineHeight) - 6)
      const last = Math.min(count, Math.ceil((offset + view) / lineHeight) + 6)
      const rows = lines.slice(first, last).map((text, index) => {
        const number = first + index + 1
        return { text, number, highlighted: number >= start && number <= end }
      })
      return { top: Math.round(top - offset + first * lineHeight), rows }
    }
  }
}

export function createPreviewTabs(read: (file: ChatPreviewFile) => Promise<PreviewResult>) {
  const tabs = shallowReactive<PreviewTab[]>([])
  const active = shallowRef<PreviewTab>()
  let requestId = 0
  function isFile(tab: PreviewTab): boolean {
    return !['changes', 'game', 'workflow'].includes(tab.content.kind)
  }

  // The basename may only resolve to an existing tab after the IPC response.
  // Keep the newest request (and its line range), regardless of completion order.
  function mergeResolvedTab(tab: PreviewTab): void {
    const key = fileKey(tab.file)
    const other = tabs.find((item) => item !== tab && isFile(item) && fileKey(item.file) === key)
    if (!other) return
    const [keep, drop] = other.requestId > tab.requestId ? [other, tab] : [tab, other]
    tabs.splice(tabs.indexOf(drop), 1)
    if (active.value === drop) active.value = keep
  }

  function activate(tab: PreviewTab): void {
    const index = tabs.findIndex(
      (item) => item.key === tab.key || (isFile(item) && fileKey(item.file) === tab.key)
    )
    if (index < 0) tabs.push(tab)
    else tabs[index] = tab
    active.value = tab
  }

  // These tabs represent the current conversation, never a path on disk.
  function openSessionTab(kind: 'game' | 'workflow', name: string): void {
    const tab = tabs.find((item) => item.content.kind === kind)
    if (tab) active.value = tab
    else
      activate(
        shallowReactive<PreviewTab>({
          requestId: ++requestId,
          key: '\0' + kind,
          name,
          file: { path: name },
          content: { kind }
        })
      )
  }
  const openGame = (name: string) => openSessionTab('game', name)
  const openWorkflow = (name: string) => openSessionTab('workflow', name)

  // Reviews never go through file IPC. A real file named "Changes" has its own tab.
  function openChanges(review: ChatPreviewChanges, name: string): void {
    if (!review.workspace.trim() || !review.files.length) return
    activate(
      shallowReactive<PreviewTab>({
        requestId: ++requestId,
        key: '\0changes:' + JSON.stringify([review.workspace, review.id]),
        name,
        file: { path: name, workspace: review.workspace },
        content: { kind: 'changes', review }
      })
    )
  }

  async function openFile(file: ChatPreviewFile): Promise<void> {
    const path = file.path.trim()
    if (!path) return
    const request = { ...file, path }
    const tab = shallowReactive<PreviewTab>({
      requestId: ++requestId,
      key: fileKey(request),
      name: path.split(/[\\/]/).pop() || path,
      file: request,
      content: { kind: 'loading' }
    })
    activate(tab)
    try {
      const result = await read(request)
      // 切换标签不会夺回焦点，已关闭、重新请求或卸载的标签不再接收旧结果。
      if (!tabs.includes(tab)) return
      tab.content = previewContent(result)
      if (result.ok && result.absPath) {
        tab.file = { ...request, path: result.absPath }
        if (result.kind !== 'model' && result.fileName) tab.name = result.fileName
        mergeResolvedTab(tab)
      }
    } catch (error) {
      if (tabs.includes(tab)) tab.content = { kind: 'failed', error: String(error) }
    }
  }

  async function chooseMatch(path: string): Promise<void> {
    const tab = active.value
    if (tab?.content.kind !== 'matches' || !tab.content.paths.includes(path)) return
    closeTab(tab)
    await openFile({ ...tab.file, path })
  }

  function closeTab(tab: PreviewTab): void {
    const index = tabs.indexOf(tab)
    if (index < 0) return
    tabs.splice(index, 1)
    if (active.value === tab) active.value = tabs[index] ?? tabs[index - 1]
  }

  function clear(): void {
    tabs.length = 0
    active.value = undefined
  }

  return {
    tabs,
    active,
    openFile,
    openGame,
    openWorkflow,
    openChanges,
    chooseMatch,
    closeTab,
    clear
  }
}
