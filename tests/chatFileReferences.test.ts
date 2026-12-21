import { describe, expect, it } from 'vitest'
import { chatFileSpans, chatFileTarget } from '../src/shared/chatFileReferences'
import { renderChatMarkdown } from '../src/shared/chatMarkdown'

const full = { copyCode: 'Copy', previewFiles: true }
const file = 'Assets/Scripts/FSCore/SnowAirDefense/Runtime/BattleController.cs'

describe('chat source file references', () => {
  it('links every range in a single inline code fragment, without changing the displayed text', () => {
    const ref =
      file + ':533–537, 674–684, 710–728, 775–789, 938–963, 1170–1204, 1506–1520, 2549–2563'
    const markdown = '- **位置**：`' + ref + '`'
    const html = renderChatMarkdown(markdown, full)
    expect(html.split('data-chat-file="' + file + '"')).toHaveLength(9)
    expect(html).toContain('data-line-start="533" data-line-end="537"')
    expect(html).toContain('data-line-start="674" data-line-end="684"')
    expect(html).toContain('data-line-start="2549" data-line-end="2563"')
    expect(html.replace(/<[^>]+>/g, '')).toContain(ref)
    expect(renderChatMarkdown(markdown, { copyCode: 'Copy' })).not.toContain('data-chat-file')
  })

  it('supports plain paths, code locations, Windows paths, and markdown links', () => {
    const refs = chatFileSpans('src/App.vue:14-19，24、28—31，src/main.ts:123:5')
    expect(refs.map(({ path, range }) => [path, range?.start, range?.end])).toEqual([
      ['src/App.vue', 14, 19],
      ['src/App.vue', 24, 24],
      ['src/App.vue', 28, 31],
      ['src/main.ts', 123, 123]
    ])
    expect(chatFileSpans('F:\\项目\\Snow Air\\Test.cs:71', true)[0]).toMatchObject({
      path: 'F:/项目/Snow Air/Test.cs',
      range: { start: 71, end: 71 }
    })
    expect(chatFileTarget('F:/demo/UI%20test.vue#L35-L42')).toEqual({
      path: 'F:/demo/UI test.vue',
      range: { start: 35, end: 42 }
    })
    const html = renderChatMarkdown('[`App.vue`](src/App.vue#L21)', full)
    expect(html.match(/data-chat-file=/g)).toHaveLength(1)
    expect(html).toContain('data-line-start="21" data-line-end="21"')
  })

  it('never adds nested file buttons to links, fenced code, remote URLs or arbitrary dotted expressions', () => {
    const markdown = [
      '[src/A.cs:18](https://example.org/src/A.cs)',
      '[`src/B.cs`](javascript:bad)',
      '```js',
      'src/Other.ts:42',
      '```',
      '`foo.getValue()` 1.0.2 & this.value https://example.org/file.md //server/x.txt'
    ].join('\n')
    const html = renderChatMarkdown(markdown, full)
    expect(html).not.toContain('data-chat-file')
    expect(html).toContain('href="https://example.org/src/A.cs"')
    expect(html).not.toContain('javascript:')
    expect(chatFileTarget('file:///private.txt')).toBeUndefined()
    expect(chatFileTarget('src/A.cs:38-33')).toBeUndefined()
    expect(chatFileTarget('src/A.cs:0')).toBeUndefined()
  })
})
