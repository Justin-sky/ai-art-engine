import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { defErrSimple, formatBi } from '@shared/errors/appError'
import { extractSvgMarkup, resolveSvgGenSystemPrompt } from '@shared/graph/svgGen'
import { sniffImageMimeFromBytes } from '@shared/media/imageMimeSniff'
import { dshHome } from '../services/dshPaths'
import { renderChatDrawing } from '../services/mcpServerService'
import { currentRequest, steeringInstruction, type LiveSteering } from './liveSteering'
import { runExternal } from './externalTransport'

const invalidDrawing = defErrSimple(
  'agents.invalidDrawing',
  'Claude Code 未返回可用的静态 SVG。请描述要画的主体和风格后重试。',
  'Claude Code did not return a usable static SVG. Describe the subject and style and retry.'
)
const renderFailed = defErrSimple(
  'agents.renderFailed',
  '无法将 Claude Code 的矢量图渲染为 PNG，请重试。',
  'Could not render the Claude Code drawing as a PNG. Please retry.'
)

// Keep generated attachments outside the project, including in read-only sessions.
function drawingRoot(): string {
  return join(realpathSync.native(dshHome()), 'claude-drawings')
}

export function drawingPreviewRoot(path: string): string | undefined {
  if (!isAbsolute(path) || !/^claude-[a-f0-9-]{36}\.png$/.test(basename(path))) return
  const root = drawingRoot()
  if (relative(root, dirname(path)) || lstatSync(root).isSymbolicLink()) return
  if (!lstatSync(path).isFile()) return
  return root
}

function staticDrawing(text: string): string {
  if (text.length > 512_000) throw new Error(formatBi(invalidDrawing))
  const svg = extractSvgMarkup(text)
  // This path accepts a single self-contained still, never HTML, scripts or external assets.
  if (
    !/^<svg\b/i.test(svg) ||
    /<svg\b/i.test(svg.slice(4)) ||
    /<\?|<!DOCTYPE|<!ENTITY|<(?:[\w.-]+:)?(?:script|style|foreignObject|image|use|animate\w*|set|iframe|object|embed|audio|video)\b/i.test(
      svg
    ) ||
    /\s(?:on\w+|(?:xlink:)?href|src)\s*=|url\((?!\s*['"]?#)/i.test(svg) ||
    !/<(?:path|rect|circle|ellipse|line|polyline|polygon|text)\b/.test(svg)
  )
    throw new Error(formatBi(invalidDrawing))
  return svg
}

/** Claude supplies the drawing itself. No application model, project context or executable tools. */
export async function drawWithClaude(
  objective: string,
  model: string | undefined,
  signal: AbortSignal,
  onOutput: (chars: number) => void,
  steering?: LiveSteering
): Promise<string> {
  signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'aiart-drawing-'))
  let svg: string
  try {
    const reply = await currentRequest(steering, () =>
      runExternal({
        id: 'claude',
        model,
        cwd,
        signal,
        locked: true,
        prompt: [
          resolveSvgGenSystemPrompt(undefined, 'en'),
          'Draw a single static illustration. Return SVG markup directly, no JSON. Do not use tools, files, scripts, stylesheets, animation, image, use, href, or external resources. Use inline presentation attributes and local gradients. Choose a suitable original scene if no subject is specified. Use a 1024x1024 viewBox unless the brief calls for another aspect ratio.',
          'Art brief: ' + JSON.stringify(objective),
          ...(steering?.revision
            ? [steeringInstruction, JSON.stringify({ liveSteering: steering.snapshot() })]
            : [])
        ].join('\n\n'),
        approve: async () => false,
        onText: () => {},
        onTool: () => {},
        onOutput
      })
    )
    signal.throwIfAborted()
    steering?.close()
    svg = staticDrawing(reply.text)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
  signal.throwIfAborted()
  const data = await renderChatDrawing(svg, signal).catch(() => {
    signal.throwIfAborted()
    throw new Error(formatBi(renderFailed))
  })
  signal.throwIfAborted()
  const prefix = 'data:image/png;base64,'
  if (!data.startsWith(prefix) || data.length > 24 * 1024 * 1024)
    throw new Error(formatBi(renderFailed))
  const bytes = Buffer.from(data.slice(prefix.length), 'base64')
  if (bytes.length < 45 || sniffImageMimeFromBytes(bytes) !== 'image/png')
    throw new Error(formatBi(renderFailed))
  mkdirSync(dshHome(), { recursive: true })
  const root = drawingRoot()
  mkdirSync(root, { recursive: true })
  if (lstatSync(root).isSymbolicLink()) throw new Error(formatBi(renderFailed))
  const path = join(root, 'claude-' + randomUUID() + '.png')
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
  return path
}
