import { describe, expect, it, vi } from 'vitest'
import type { ChatMsg } from '../src/renderer/src/composables/useChatHistory'
import type { ComposerDraft } from '../src/renderer/src/features/chat/composerDrafts'
import { ComposerHistory, sentPrompts } from '../src/renderer/src/features/chat/composerHistory'

const messages: ChatMsg[] = [
  { kind: 'user', text: 'first\nline' },
  { kind: 'assistant', text: 'answer' },
  { kind: 'user', text: 'first\nline' },
  { kind: 'status', text: 'working' },
  { kind: 'user', text: ' ' },
  { kind: 'user', text: '<b>第二条</b>', steered: true }
]

function setup(text: string) {
  const chip = { name: 'mention' }
  const nodes: unknown[] = [text, chip]
  const selection = { rangeCount: 0, collapse: vi.fn(), getRangeAt: vi.fn() }
  const editor = {
    childNodes: nodes,
    get firstChild() {
      return nodes[0]
    },
    ownerDocument: {
      getSelection: () => selection,
      createTextNode: (value: string) => value,
      createDocumentFragment: () => ({
        children: [] as unknown[],
        appendChild() {
          this.children.push(nodes.shift())
        }
      })
    },
    replaceChildren(value: string | { children: unknown[] }) {
      nodes.splice(0, nodes.length, ...(typeof value === 'string' ? [value] : value.children))
    }
  } as unknown as HTMLElement
  const draft: ComposerDraft = {
    key: text,
    text,
    revision: 0,
    content: {} as DocumentFragment,
    references: [{ path: 'image.png', name: 'image', type: 'image', thumbUrl: '' }]
  }
  return { editor, draft, nodes, chip, selection }
}

describe('composer history', () => {
  it('selects sent text only and skips empty or adjacent duplicates', () => {
    expect(sentPrompts(messages)).toEqual(['<b>第二条</b>', 'first\nline'])
    expect(sentPrompts([])).toEqual([])
  })
  it('restores the exact local draft, references and editor nodes without crossing sessions', () => {
    const history = new ComposerHistory()
    const a = setup('draft A')
    const b = setup('draft B')
    const { editor, draft, nodes, chip } = a
    const refs = draft.references
    const move = (delta: -1 | 1) => history.move(editor, draft, messages, delta)
    expect(move(1)).toBe(false)
    expect(move(-1)).toBe(true)
    expect(nodes).toEqual(['<b>第二条</b>'])
    expect(draft.references).toEqual([])
    expect(draft.revision).toBeGreaterThan(0)
    expect(history.move(b.editor, b.draft, [], -1)).toBe(false)
    expect(history.move(b.editor, b.draft, messages, 1)).toBe(false)
    expect(b.nodes).toEqual(['draft B', b.chip])
    move(-1)
    move(-1)
    expect(draft.text).toBe('first\nline')
    move(1)
    expect(draft.text).toBe('<b>第二条</b>')
    move(1)
    expect(nodes).toEqual(['draft A', chip])
    expect(nodes[1]).toBe(chip)
    expect(draft.text).toBe('draft A')
    expect(draft.references).toBe(refs)
    expect(move(1)).toBe(false)
  })
  it('uses the visual line for a caret after an inline attachment', () => {
    const history = new ComposerHistory()
    const { editor, draft, selection } = setup('caption')
    Object.assign(editor, {
      contains: () => true,
      textContent: 'caption image.png',
      innerText: 'caption\nimage.png',
      querySelector: () => null
    })
    selection.rangeCount = 1
    selection.getRangeAt.mockReturnValue({
      collapsed: true,
      startContainer: editor,
      startOffset: 2,
      cloneRange: () => ({
        selectNodeContents: vi.fn(),
        getClientRects: () => [
          { top: 1, bottom: 19 },
          { top: 2, bottom: 18 }
        ]
      }),
      getBoundingClientRect: () => ({ height: 0 })
    })
    expect(history.move(editor, draft, messages, -1)).toBe(true)
    expect(draft.text).toBe('<b>第二条</b>')
  })

  it('leaves selections alone and exits history when the editor changes', () => {
    const history = new ComposerHistory()
    const { editor, draft, selection } = setup('untouched')
    selection.rangeCount = 1
    selection.getRangeAt.mockReturnValue({ collapsed: false })
    expect(history.move(editor, draft, messages, -1)).toBe(false)
    expect(draft.text).toBe('untouched')
    selection.rangeCount = 0
    history.move(editor, draft, messages, -1)
    history.reset(draft)
    draft.text = 'edited'
    expect(history.move(editor, draft, messages, 1)).toBe(false)
    expect(draft.text).toBe('edited')
  })
})
