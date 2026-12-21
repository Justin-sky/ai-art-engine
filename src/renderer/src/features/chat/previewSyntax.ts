import type { Token } from 'monaco-editor'

type SyntaxToken = Pick<Token, 'offset' | 'type'>
type Tokenize = (text: string) => SyntaxToken[][]
type Fragment = { text: string; kind: string }

// Use a related grammar for formats without a built-in Monaco file association.
const aliases: Record<string, string> = {
  vue: 'html',
  jsx: 'javascript',
  tsx: 'typescript',
  cjs: 'javascript',
  mjs: 'javascript',
  jsonl: 'json',
  shader: 'cpp',
  glsl: 'cpp',
  cfg: 'ini',
  toml: 'ini',
  mdx: 'markdown'
}

export function previewCodeExtension(path: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  return !ext || ext === 'txt' || ext === 'csv' ? '' : ext
}

export async function loadPreviewTokenizer(
  ext: string,
  { editor, languages }: typeof import('monaco-editor')
): Promise<Tokenize | undefined> {
  const id =
    languages.getLanguages().find((lang) => lang.extensions?.includes('.' + ext))?.id ??
    aliases[ext]
  if (!id) return
  // tokenize() is synchronous. Await the lazy grammar before its first use.
  // Only request tokens, never inject the HTML or change the editor theme.
  await editor.colorize('', id, {})
  return (text) => editor.tokenize(text, id)
}

function tokenKind(type: string, text: string, line: string, end: number): string {
  const [group, detail] = type.split('.')
  switch (group) {
    case 'identifier':
      if (line[end] === '(') return 'call'
      return /^[A-Z]/.test(text) ? 'type' : 'variable'
    case 'keyword':
    case 'tag':
      return 'keyword'
    case 'namespace':
      return text.trimStart().startsWith('#') ? 'directive' : 'type'
    case 'type':
    case 'attribute':
      return detail === 'value' ? 'string' : 'type'
    case 'string':
      return detail === 'key' ? 'variable' : 'string'
    case 'comment':
    case 'number':
    case 'variable':
    case 'directive':
    case 'regexp':
      return group
    default:
      return ''
  }
}

function fragments(line: string, tokens?: SyntaxToken[]): Fragment[] {
  if (!tokens?.length) return [{ text: line, kind: '' }]
  const result: Fragment[] = []
  if (tokens[0].offset) result.push({ text: line.slice(0, tokens[0].offset), kind: '' })
  for (const [index, token] of tokens.entries()) {
    const end = tokens[index + 1]?.offset ?? line.length
    const text = line.slice(token.offset, end)
    const kind = tokenKind(token.type, text, line, end)
    const last = result.at(-1)
    if (last?.kind === kind) last.text += text
    else result.push({ text, kind })
  }
  return result
}

const PAGE_SIZE = 128
const MAX_LINE_LENGTH = 2500

/** Bound work to nearby lines. Include the preceding page for multiline tokens. */
export function createPreviewHighlighter(lines: readonly string[], tokenize: Tokenize) {
  const pages = new Map<number, SyntaxToken[][]>()
  return (lineNumber: number): Fragment[] => {
    const index = lineNumber - 1
    const line = lines[index]
    if (line.length > MAX_LINE_LENGTH) return fragments(line)
    const page = Math.floor(index / PAGE_SIZE) * PAGE_SIZE
    let tokens = pages.get(page)
    if (!tokens) {
      const start = Math.max(0, page - PAGE_SIZE)
      const context = lines.slice(start, page + PAGE_SIZE)
      try {
        const text = context.map((s) => (s.length > MAX_LINE_LENGTH ? '' : s)).join('\n')
        tokens = tokenize(text).slice(page - start)
      } catch {
        tokens = []
      }
      if (pages.size === 3) pages.delete(pages.keys().next().value!)
      pages.set(page, tokens)
    }
    return fragments(line, tokens[index - page])
  }
}
