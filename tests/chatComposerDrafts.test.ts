import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useComposerDrafts } from '../src/renderer/src/features/chat/composerDrafts'

beforeEach(() => {
  vi.stubGlobal('document', {
    createDocumentFragment: () => ({ replaceChildren: vi.fn() })
  })
})

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const scope = ref('studio')
  const id = ref('a')
  return { scope, id, ...useComposerDrafts(scope, id) }
}

describe('chat composer drafts', () => {
  it('switches multiline text and references together, including across projects', () => {
    const chat = setup()
    const first = chat.composer.value
    first.text = 'one\ntwo @Assets/a.png'
    first.references.push({ path: 'Assets/a.png', name: 'a', type: 'image', thumbUrl: '' })

    chat.id.value = 'b'
    expect(chat.draft.value).toBe('')
    expect(chat.referenced.value).toEqual([])
    chat.composer.value.text = 'second'

    chat.scope.value = 'client'
    chat.id.value = 'a'
    expect(chat.draft.value).toBe('')
    expect(chat.composer.value.content).not.toBe(first.content)
    chat.composer.value.text = 'another project'

    chat.scope.value = 'studio'
    expect(chat.composer.value).toBe(first)
    expect(chat.draft.value).toBe('one\ntwo @Assets/a.png')
    expect(chat.referenced.value.map((item) => item.path)).toEqual(['Assets/a.png'])
    chat.id.value = 'b'
    expect(chat.draft.value).toBe('second')
    expect(chat.referenced.value).toEqual([])
  })

  it('keeps pending media with its original draft and invalidates it on send', () => {
    const chat = setup()
    const owner = chat.composer.value
    const revision = owner.revision
    chat.id.value = 'b'
    chat.composer.value.text = 'keep me'
    owner.references.push({ path: 'x.png', name: 'x', type: 'image', thumbUrl: 'thumb' })
    owner.text = '@x.png'
    expect(chat.referenced.value).toEqual([])

    chat.id.value = 'a'
    expect(chat.referenced.value[0].thumbUrl).toBe('thumb')
    expect(owner.revision).toBe(revision)
    chat.clearDraft()
    expect(owner.revision).not.toBe(revision)
    expect(owner.content.replaceChildren).toHaveBeenCalledOnce()
    chat.id.value = 'b'
    expect(chat.draft.value).toBe('keep me')
    chat.id.value = 'a'
    expect(chat.draft.value).toBe('')
    expect(chat.referenced.value).toEqual([])
  })

  it('deleting a conversation releases only its draft', () => {
    const chat = setup()
    const first = chat.composer.value
    first.text = 'discard'
    chat.id.value = 'b'
    chat.composer.value.text = 'stay'
    chat.discardDraft('studio', 'a')
    expect(chat.draft.value).toBe('stay')
    expect(first.revision).toBe(1)
    chat.id.value = 'a'
    expect(chat.composer.value).not.toBe(first)
    expect(chat.draft.value).toBe('')
  })
})
