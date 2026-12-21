import { describe, expect, it, vi } from 'vitest'
import {
  createPreviewHighlighter,
  previewCodeExtension
} from '@renderer/features/chat/previewSyntax'
import { createPreviewSource } from '@renderer/features/chat/previewTabs'

describe('chat source syntax', () => {
  it('shows code without a line reference from the top, without selecting a line', () => {
    expect(previewCodeExtension('Assets/Scripts/Editor/StageEditor.CS')).toBe('cs')
    expect(previewCodeExtension('note.txt')).toBe('')
    expect(previewCodeExtension('data.csv')).toBe('')
    const source = createPreviewSource('using System;\r\n\r\nclass Test {}')!
    expect(source.label).toBe('')
    expect(source.targetTop(20)).toBe(0)
    expect(source.lines).toEqual(['using System;', '', 'class Test {}'])
    expect(source.visibleLines(0, 60).rows.some((row) => row.highlighted)).toBe(false)
  })

  it('styles C# tokens without changing whitespace, HTML-like strings or Unicode', () => {
    const pieces = [
      ['keyword.public.cs', 'public', 'keyword'],
      ['', ' ', ''],
      ['keyword.void.cs', 'void', 'keyword'],
      ['', ' ', ''],
      ['identifier.cs', 'DrawWaveList', 'call'],
      ['delimiter.cs', '(', ''],
      ['number.cs', '24', 'number'],
      ['delimiter.cs', ', ', ''],
      ['string.cs', '"<b>雪❄</b>"', 'string'],
      ['delimiter.cs', ');\t', ''],
      ['comment.cs', '// 注释', 'comment']
    ]
    let line = ''
    const tokens = pieces.map(([type, text]) => {
      const offset = line.length
      line += text
      return { offset, type }
    })
    const highlight = createPreviewHighlighter([line], () => [tokens])
    expect(highlight(1)).toEqual(pieces.map(([, text, kind]) => ({ text, kind })))
    expect(
      highlight(1)
        .map((part) => part.text)
        .join('')
    ).toBe(line)
  })

  it('carries multiline context across a page, reuses its tokens and bounds work for distant lines', () => {
    const lines = Array<string>(50_000).fill('code')
    lines[127] = '/*'
    lines[128] = 'continued */'
    const tokenize = vi.fn((text: string) => {
      const rows = text.split('\n')
      return rows.map((_, i) => [{ offset: 0, type: rows[i - 1] === '/*' ? 'comment.cs' : '' }])
    })
    const highlight = createPreviewHighlighter(lines, tokenize)
    expect(highlight(129)).toEqual([{ text: 'continued */', kind: 'comment' }])
    highlight(130)
    expect(tokenize).toHaveBeenCalledTimes(1)
    highlight(49_999)
    expect(tokenize).toHaveBeenCalledTimes(2)
    expect(tokenize.mock.calls.every(([text]) => text.length < 2000)).toBe(true)
  })

  it('keeps the original text if a grammar fails or a minified line is too long', () => {
    const long = 'x'.repeat(100_000)
    const tokenize = vi.fn(() => {
      throw new Error('bad grammar')
    })
    const highlight = createPreviewHighlighter([long, '<raw>'], tokenize)
    expect(highlight(1)).toEqual([{ text: long, kind: '' }])
    expect(tokenize).not.toHaveBeenCalled()
    expect(highlight(2)).toEqual([{ text: '<raw>', kind: '' }])
    expect(tokenize).toHaveBeenCalledWith('\n<raw>')
  })
})
