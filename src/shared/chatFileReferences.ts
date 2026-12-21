import type { HarnessFileViewerKind } from './ipc'
import {
  AUDIO_FILE_EXTENSIONS,
  HTML_FILE_EXTENSIONS,
  IMAGE_FILE_EXTENSIONS,
  MODEL_FILE_EXTENSIONS,
  VIDEO_FILE_EXTENSIONS
} from './mediaFileExtensions'

/** Character offsets are in the original message. Line numbers are one-based and inclusive. */
export interface ChatFileReference {
  path: string
  range?: { start: number; end: number }
}

interface FileSpan extends ChatFileReference {
  from: number
  to: number
}

// Keep inferred chat links in sync with the file types the preview can actually open.
const kinds = new Map<string, HarnessFileViewerKind>()
const extensions: Record<HarnessFileViewerKind, readonly string[]> = {
  audio: AUDIO_FILE_EXTENSIONS,
  html: HTML_FILE_EXTENSIONS,
  image: IMAGE_FILE_EXTENSIONS,
  video: [...VIDEO_FILE_EXTENSIONS, 'avi'],
  binary: MODEL_FILE_EXTENSIONS,
  markdown: ['md', 'mdx', 'markdown'],
  text: 'txt json jsonl yaml yml toml xml csv ts tsx js jsx mjs cjs vue css scss py cs c cpp h glsl shader lua sh ps1 ini cfg'.split(
    ' '
  )
}
for (const [kind, values] of Object.entries(extensions)) {
  for (const ext of values) kinds.set('.' + ext, kind as HarnessFileViewerKind)
}

export function chatFileKind(ext: string): HarnessFileViewerKind {
  return kinds.get(ext.toLowerCase()) ?? 'binary'
}

function supportedFile(path: string): boolean {
  return kinds.has(path.slice(path.lastIndexOf('.')).toLowerCase())
}
const FILE =
  /(?:^|[\s（(【[“"'，、。；：,;])((?:[a-z]:[\\/])?[\p{L}\p{N}_$~.+/\\-]+\.[a-z][a-z0-9]{0,12})(?=$|[\s）)】\]”"'，、。；：,;:!?#]|\.(?:\s|$))/giu
const LINES =
  /([:：]|#(?=L)|[,，、])[ \t]*L?([1-9]\d{0,8})(?:[ \t]*[-–—‑~～][ \t]*L?([1-9]\d{0,8})|:\d+)?(?![\d\w])/iy

function fileSpan(path: string, from: number, to: number): FileSpan | undefined {
  path = path.replace(/\\/g, '/')
  if (!path || path.startsWith('//') || /[\r\n\t\0]/.test(path)) return
  if (path.replace(/^[a-z]:\//i, '').includes(':') || !/\.[\w-]+$/.test(path)) return
  return { path, from, to }
}

// In "File.cs:12–16, 25–37" the first link includes the path. Subsequent
// links inherit that path, without duplicating it in the displayed message.
function spansForFile(text: string, file: FileSpan): FileSpan[] {
  const spans: FileSpan[] = []
  LINES.lastIndex = file.to
  for (let m = LINES.exec(text); m; m = LINES.exec(text)) {
    const first = spans.length === 0
    const continuation = /[,，、]/.test(m[1])
    if (first ? continuation : !continuation) break
    const start = Number(m[2])
    const end = Number(m[3] ?? m[2])
    if (end < start) break
    const from = first ? file.from : m.index + m[0].search(/[L\d]/i)
    spans.push({ path: file.path, range: { start, end }, from, to: LINES.lastIndex })
  }
  return spans.length ? spans : [file]
}

/** Scan original Markdown text tokens only, never generated HTML, URLs or fenced code. */
export function chatFileSpans(text: string, inlineCode = false): FileSpan[] {
  if (!text.includes('.')) return []
  // Backticks delimit paths containing spaces, which would be ambiguous in prose.
  if (inlineCode && text.includes(' ')) {
    const match =
      /^(?:[a-z]:[\\/])?[\p{L}\p{N}_$~.+/\\ ()-]+\.[a-z][a-z0-9]{0,12}(?=[:：#]|$)/iu.exec(text)
    if (match && supportedFile(match[0]) && /[\\/]/.test(match[0].split(' ')[0])) {
      const span = fileSpan(match[0], 0, match[0].length)
      if (span) return spansForFile(text, span)
    }
  }
  const spans: FileSpan[] = []
  for (const match of text.matchAll(FILE)) {
    const path = match[1]
    if (!supportedFile(path)) continue
    const to = match.index + match[0].length
    const file = fileSpan(path, to - path.length, to)
    if (file) spans.push(...spansForFile(text, file))
  }
  return spans
}

/** Explicit Markdown targets may use a numeric suffix or a GitHub-style #L12-L20 fragment. */
export function chatFileTarget(href: string): ChatFileReference | undefined {
  let text: string
  try {
    text = decodeURIComponent(href.replace(/#(?!L\d).*$/i, '')).trim()
  } catch {
    return
  }
  const suffix = /(?:[:：]|#L)(?=L?\d)[^/\\:]*?(?::\d+)?$/i.exec(text)
  const path = suffix ? text.slice(0, suffix.index) : text
  const file = fileSpan(path, 0, path.length)
  if (!file) return
  const [span] = spansForFile(text, file)
  if (span.to !== text.length) return
  return { path: file.path, range: span.range }
}
