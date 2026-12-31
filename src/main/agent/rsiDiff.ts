import { structuredPatch } from 'diff'
import type { RsiWorkspace, RsiFiles } from './rsiWorkspace'

// Lines exclusive to one side never enter jsdiff's edit graph. Let any number
// through, while keeping the quadratic search for reordered matches bounded.
// The fallback is deterministic so a checkpoint always reproduces the same diff.
function oneSided(lines: string[], other: string[]): number {
  const shared = new Set(other)
  let count = 0
  for (const line of lines) if (!shared.has(line)) count++
  return count
}

// Also used for verifying the old single-span checkpoint format before migration.
function replacement(before: string[], after: string[]): string {
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let l = before.length,
    r = after.length
  while (l > start && r > start && before[l - 1] === after[r - 1]) {
    l--
    r--
  }
  const from = Math.max(0, start - 2)
  const tail = Math.min(2, after.length - r)
  return (
    [
      `@@ -${before.length ? from + 1 : 0},${l - from + tail} +${from + 1},${r - from + tail} @@`,
      ...before.slice(from, start).map((v) => ' ' + v),
      ...before.slice(start, l).map((v) => '-' + v),
      ...after.slice(start, r).map((v) => '+' + v),
      ...after.slice(r, r + tail).map((v) => ' ' + v)
    ].join('\n') + '\n'
  )
}

// Keep the canonical diff independent of display pages and model context windows.
// The final LF encodes the last split('\n') element, including an empty last line.
export async function changesForReview(
  ws: RsiWorkspace,
  files: RsiFiles,
  legacy = false
): Promise<string> {
  let result = ''
  for (const [path, content] of Object.entries(files)) {
    const original = await ws.original(path)
    if (original === content) continue
    const before = original === undefined ? [] : original.split('\n')
    const after = content.split('\n')
    result += '--- ' + (original === undefined ? '/dev/null' : path) + '\n+++ ' + path + '\n'
    if (legacy || original === undefined) {
      result += replacement(before, after)
      continue
    }
    const distance = 1024
    const addedOrDeleted =
      before.length + after.length > distance
        ? oneSided(before, after) + oneSided(after, before)
        : 0
    const patch = structuredPatch(
      path,
      path,
      original + '\n',
      content + '\n',
      undefined,
      undefined,
      { context: 2, maxEditLength: addedOrDeleted + distance }
    )
    if (!patch) {
      // A pathological reorder is still reviewed in full, including every deletion.
      result += replacement(before, after)
      continue
    }
    for (const h of patch.hunks) {
      result += `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@\n`
      result += h.lines.join('\n') + '\n'
    }
  }
  return result
}
