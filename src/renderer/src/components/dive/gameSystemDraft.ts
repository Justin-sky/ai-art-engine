import { findGddSectionSpan, type GddSectionKey } from '@shared/gameAssets/gameSystemDesignBridge'
import type { GraphValue, GraphNode } from '@shared/graph'
import { readGraphRunText } from '../../features/graph/readGraphRunText'

export const sectionOrder: GddSectionKey[] = [
  'overview',
  'goals',
  'features',
  'uiLayout',
  'uiRequirements',
  'dataConfig'
]

/** Preserve the document's own heading hierarchy, including a title followed by H2 sections. */
export function appendDesignBlock(
  text: string,
  key: GddSectionKey,
  heading: string,
  body: string
): { text: string; start: number } {
  const section = findGddSectionSpan(text, key)
  const adjacent = section ? [] : sectionOrder.map((id) => findGddSectionSpan(text, id))
  const next = adjacent.slice(sectionOrder.indexOf(key) + 1).find(Boolean)
  const level = section?.level ?? next?.level ?? adjacent.find(Boolean)?.level ?? 1
  const pos = section?.end ?? next?.start ?? text.length
  const before = text.slice(0, pos).trimEnd()
  const after = text.slice(pos)
  const prefix =
    (before ? before + '\n\n' : '') + (section ? '' : '#'.repeat(level) + ' ' + heading + '\n')
  const content = level > 1 ? body.replace(/^## /gm, '### ') : body
  return { text: prefix + content + (after ? '\n\n' + after : '\n'), start: prefix.length }
}

/** Review unresolved template parameters separately from structural checks. */
export function pendingDesignLines(text: string): { start: number; label: string }[] {
  const pending: { start: number; label: string }[] = []
  const unresolved = /待(?:补充|定|配置|接入|确认|填写)|\b(?:TODO|TBD)\b/i // cjk-ok
  let inCode = false
  let start = 0
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) inCode = !inCode
    else if (!inCode && unresolved.test(line)) {
      pending.push({ start, label: line })
    }
    start += line.length + 1
  }
  return pending
}

/** UI split consumes inline prompts, while game system versions may only carry a file path. */
export async function hydrateDesignInput(
  source: GraphNode | undefined,
  value: GraphValue | undefined
): Promise<GraphValue | undefined> {
  if (source?.typeId !== 'asset.gameSystem' || value?.kind !== 'text') return value
  if (value.text?.trim() && value.text.trim() !== '…') return value
  const path = value.relativePath?.trim() || source.params.previewRelativePath?.trim()
  return path ? { ...value, text: await readGraphRunText(path) } : value
}
