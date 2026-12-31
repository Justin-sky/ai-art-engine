/** A presentation/request size only. There is no limit on the number of pages. */
export const REVIEW_PAGE_CHARS = 24_000

export interface ReviewPage {
  /** Concatenating these slices reproduces the canonical diff exactly. */
  changes: string
  /** Repeat the file and hunk labels separately when starting inside a hunk. */
  context: string
  /** Prefix of a very long line continued from the preceding page. */
  continued: string
}

export function reviewPages(diff: string, size = REVIEW_PAGE_CHARS, offset = 0): ReviewPage[] {
  if (!Number.isSafeInteger(size) || size < 2) throw new RangeError('Invalid review page size')
  if (!Number.isSafeInteger(offset) || offset < 0 || (offset && offset >= diff.length))
    throw new RangeError('Invalid review offset')
  if (!offset && diff.length <= size) return [{ changes: diff, context: '', continued: '' }]

  // A removed/added pair may itself look like a file header. Only a genuine,
  // unprefixed hunk marker can introduce a new range in a generated diff.
  const markers = diff.matchAll(
    /(?:^|\n)(?:(--- [^\n]*\n\+\+\+ [^\n]*\n))?(@@ -\d+,\d+ \+\d+,\d+ @@)(?=\n)/g
  )
  const pages: ReviewPage[] = []
  let next = markers.next().value
  let file = '',
    hunk = ''
  let line = offset ? diff.lastIndexOf('\n', offset - 1) + 1 : 0
  const position = () => (next ? next.index + Number(next[0].startsWith('\n')) : Infinity)
  const advanceTo = (at: number) => {
    while (next && position() < at) {
      if (next[1]) file = next[1]
      hunk = next[2] + '\n'
      next = markers.next().value
    }
  }
  while (offset < diff.length) {
    advanceTo(offset)
    const context = position() === offset ? (next?.[1] ? '' : file) : file + hunk
    const continued = line < offset ? diff[line] : ''
    let end = Math.min(diff.length, offset + size)
    if (end < diff.length) {
      // Prefer whole hunks, then lines. A single long line is also reviewable.
      advanceTo(offset + size / 2)
      const newline = offset + diff.slice(offset, end).lastIndexOf('\n') + 1
      if (position() <= end) end = position()
      else if (newline >= offset + size / 2) end = newline
      else if (
        /[\uD800-\uDBFF]/.test(diff[end - 1]) ||
        (diff[end - 1] === '\r' && diff[end] === '\n')
      )
        end--
    }
    const changes = diff.slice(offset, end)
    pages.push({ changes, context, continued })
    const last = changes.lastIndexOf('\n')
    if (last >= 0) line = offset + last + 1
    offset = end
  }
  return pages
}
