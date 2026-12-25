import { computed, reactive, type Directive, type Ref } from 'vue'
import type { AssetType } from '@shared/domain'

export interface ComposerDraft {
  key: string
  text: string
  references: { path: string; name: string; type: AssetType; thumbUrl: string }[]
  content: DocumentFragment
  revision: number
}

// Keep rich editor nodes in memory only. Moving the nodes preserves line breaks,
// workflow chips and image previews without parsing or persisting clipboard HTML.
export const vComposerDraft: Directive<HTMLElement, ComposerDraft> = {
  mounted(el, { value }) {
    el.replaceChildren(value.content)
  },
  beforeUnmount(el, { value }) {
    while (el.firstChild) value.content.appendChild(el.firstChild)
  }
}

export function useComposerDrafts(scope: Ref<string>, sessionId: Ref<string>) {
  const drafts = new Map<string, ComposerDraft>()
  const keyFor = (project: string, id: string) => JSON.stringify([project, id])
  const composer = computed(() => {
    const key = keyFor(scope.value, sessionId.value)
    let entry = drafts.get(key)
    if (!entry) {
      entry = reactive<ComposerDraft>({
        key,
        text: '',
        references: [],
        content: document.createDocumentFragment(),
        revision: 0
      })
      drafts.set(key, entry)
    }
    return entry
  })

  function clearDraft(): void {
    const entry = composer.value
    entry.revision++
    entry.text = ''
    entry.references = []
    entry.content.replaceChildren()
  }

  function discardDraft(project: string, id: string): void {
    const key = keyFor(project, id)
    const entry = drafts.get(key)
    if (entry) entry.revision++
    drafts.delete(key)
  }

  return {
    composer,
    draft: computed(() => composer.value.text),
    referenced: computed(() => composer.value.references),
    clearDraft,
    discardDraft
  }
}
