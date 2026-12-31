import { describe, expect, it } from 'vitest'
import { reviewPages, REVIEW_PAGE_CHARS } from '@shared/reviewPages'

const header = '--- 报告.md\n+++ 报告.md\n'
const hunk = '@@ -1,1 +1,1 @@\n'
const other = '--- /dev/null\n+++ 第二份.md\n'
const second = '@@ -0,0 +1,1 @@\n'

describe('lossless review pages', () => {
  it('keeps small changes together and covers the empty read-only diff once', () => {
    const exact = header + hunk + '+first\n'
    for (const diff of [exact, ''])
      expect(reviewPages(diff, exact.length)).toEqual([
        { changes: diff, context: '', continued: '' }
      ])
  })

  it('prefers hunk and file boundaries and labels continuations without changing the payload', () => {
    const first = header + hunk + '-old\n+new\n' + ' context\n'.repeat(10)
    const tail = '@@ -10,1 +10,1 @@\n' + '-before\n+after\n'.repeat(8)
    const last = other + second + '+ab\n'.repeat(30)
    const pages = reviewPages(first + tail + last, 176)
    expect(pages.map((p) => p.changes)).toEqual([first, tail, last])
    expect(pages.map((p) => p.context)).toEqual(['', header, ''])
  })

  it('never tears an emoji, CRLF or a remote approval, including multi-page single lines', () => {
    const first = header + hunk + '-' + '😄'.repeat(50_000) + '\r\n+new\n'
    const diff = first + other + second + '+' + '中😄\r\n+'.repeat(24000) + 'END\n'
    const pages = reviewPages(diff)
    expect(pages.length).toBeGreaterThan(8)
    expect(pages.map((p) => p.changes).join('')).toBe(diff)
    expect(pages[1]).toMatchObject({ context: header + hunk, continued: '-' })
    expect(pages.at(-1)?.context).toBe(other + second)
    for (const { changes, context, continued } of pages) {
      expect(changes.length).toBeLessThanOrEqual(REVIEW_PAGE_CHARS)
      expect(changes).not.toMatch(/\p{Cs}|\r$/u)
      const detail = context + continued + changes
      expect(detail).toMatch(/^--- [^\n]+\n\+\+\+ [^\n]+\n@@ /)
      expect(detail.length).toBeLessThanOrEqual(32_000)
    }
    const offset = pages[0].changes.length + pages[1].changes.length
    expect(reviewPages(diff, REVIEW_PAGE_CHARS, offset)).toEqual(pages.slice(2))
  })

  it('does not mistake removed and added Markdown rules for new file labels', () => {
    const diff = header + hunk + '--- fake\n+++ fake\n+' + 'x'.repeat(75_000)
    const pages = reviewPages(diff)
    expect(pages.slice(1).every((p) => p.context === header + hunk && p.continued === '+')).toBe(
      true
    )
    expect(pages.map((p) => p.changes).join('')).toBe(diff)
  })
})
