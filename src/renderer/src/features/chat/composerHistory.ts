import type { ChatMsg } from '../../composables/useChatHistory'
import type { ComposerDraft } from './composerDrafts'

interface Browsing {
  entries: string[]
  index: number
  saved: Pick<ComposerDraft, 'text' | 'content' | 'references'>
}

// Capture sent prompts once per browsing session. Background replies or newly
// queued messages must not move the cursor while the user is navigating.
export function sentPrompts(messages: readonly ChatMsg[]): string[] {
  const entries: string[] = []
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.kind === 'user' && message.text.trim() && entries.at(-1) !== message.text)
      entries.push(message.text)
  }
  return entries
}

function atBoundary(editor: HTMLElement, caret: Range, delta: number, browsing: boolean): boolean {
  if (!caret.collapsed || !editor.contains(caret.startContainer)) return false
  if (!editor.firstChild) return true
  // Recalled messages start with the caret after the last node, including long prompts.
  if (caret.startContainer === editor) {
    if (caret.startOffset === 0 && delta < 0) return true
    if (caret.startOffset === editor.childNodes.length && (delta > 0 || browsing)) return true
  }
  // Respect soft wraps as well as explicit line breaks in the contenteditable.
  const content = caret.cloneRange()
  content.selectNodeContents(editor)
  const lines = content.getClientRects()
  if (!lines.length) return true
  const edge = lines[delta < 0 ? 0 : lines.length - 1]
  const cursor = caret.getBoundingClientRect()
  // A caret between nodes has no rectangle. Inline attachment labels introduce
  // artificial line breaks in innerText, so rely on the layout and explicit breaks.
  if (!cursor.height)
    return (
      lines[0].bottom > lines[lines.length - 1].top &&
      !editor.textContent?.includes('\n') &&
      !editor.querySelector(':scope > br')
    )
  return delta < 0 ? cursor.top < edge.bottom : cursor.bottom > edge.top
}

export class ComposerHistory {
  private readonly positions = new WeakMap<ComposerDraft, Browsing>()

  reset(draft: ComposerDraft): void {
    this.positions.delete(draft)
  }

  move(
    editor: HTMLElement,
    draft: ComposerDraft,
    messages: readonly ChatMsg[],
    delta: -1 | 1
  ): boolean {
    let state = this.positions.get(draft)
    if (!state && delta > 0) return false
    const selection = editor.ownerDocument.getSelection()
    if (
      !selection ||
      (selection.rangeCount && !atBoundary(editor, selection.getRangeAt(0), delta, !!state))
    )
      return false
    if (!state) {
      const entries = sentPrompts(messages)
      if (!entries.length) return false
      // Move the actual nodes so returning to the draft also restores chips and previews.
      const content = editor.ownerDocument.createDocumentFragment()
      while (editor.firstChild) content.appendChild(editor.firstChild)
      state = {
        entries,
        index: -1,
        saved: { content, text: draft.text, references: draft.references }
      }
      this.positions.set(draft, state)
    }
    const next = state.index - delta
    if (next >= state.entries.length) return true
    // In-flight drops and pastes belong to the old editor revision.
    draft.revision++
    if (next < 0) {
      editor.replaceChildren(state.saved.content)
      draft.text = state.saved.text
      draft.references = state.saved.references
      this.reset(draft)
    } else {
      state.index = next
      draft.text = state.entries[next]
      draft.references = []
      editor.replaceChildren(editor.ownerDocument.createTextNode(draft.text))
    }
    selection.collapse(editor, editor.childNodes.length)
    editor.scrollTop = editor.scrollHeight
    return true
  }
}
