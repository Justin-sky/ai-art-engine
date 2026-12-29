import { defineStore } from 'pinia'
import { computed, onScopeDispose, reactive, ref, shallowRef } from 'vue'
import type { AgentWorkflow } from '@shared/agentWorkflow'
import {
  instantiateTemplate,
  readWorkflowTemplates,
  workflowLibraryTitle,
  workflowTemplate,
  writeWorkflowTemplates,
  WORKFLOW_TEMPLATES_KEY,
  type WorkflowTemplate
} from '../features/chat/workflowTemplates'

export const useWorkflowTemplates = defineStore('workflowTemplates', () => {
  const items = shallowRef<WorkflowTemplate[]>([])
  const favorites = computed(() => items.value.filter((item) => item.favorite))
  const byTitle = computed(() => new Map(items.value.map((item) => [item.title, item])))
  // A user can save a running session's plan under a new name. Never persist session IDs.
  const savedNames = reactive(new Map<string, string>())
  const unavailable = ref(false)
  const error = ref<'templateSaveFailed' | 'invalidTemplate' | 'nameConflict'>()

  function load() {
    try {
      items.value = readWorkflowTemplates(localStorage)
      unavailable.value = false
    } catch {
      items.value = []
      unavailable.value = true
    }
  }
  load()
  function onStorage(event: StorageEvent) {
    if (event.key === WORKFLOW_TEMPLATES_KEY || event.key === null) load()
  }
  window.addEventListener('storage', onStorage)
  onScopeDispose(() => window.removeEventListener('storage', onStorage))

  function commit(next: WorkflowTemplate[]) {
    if (unavailable.value) return false
    try {
      writeWorkflowTemplates(localStorage, next)
      items.value = next
      error.value = undefined
      return true
    } catch {
      error.value = 'templateSaveFailed'
      return false
    }
  }

  function find(title: string) {
    return byTitle.value.get(title)
  }

  // Compare only the whitelisted plan. Finishing a run must not clear its star.
  function matches(item: WorkflowTemplate, source: WorkflowTemplate) {
    return JSON.stringify(item.nodes) === JSON.stringify(workflowTemplate(source).nodes)
  }

  function titleFor(source: AgentWorkflow | WorkflowTemplate, genericTitle: string) {
    if (!('id' in source)) return source.title
    const alias = savedNames.get(source.id)
    if (alias && find(alias)) return alias
    const original = find(source.title)
    if (original && matches(original, source)) return original.title
    return workflowLibraryTitle(source, genericTitle)
  }

  function save(entry: WorkflowTemplate, replace = false, workflowId?: string) {
    const draft = instantiateTemplate(entry)
    if (!draft) {
      error.value = 'invalidTemplate'
      return false
    }
    const clean = workflowTemplate(draft)
    const previous = find(clean.title)
    if (previous && !replace && !matches(previous, clean)) {
      error.value = 'nameConflict'
      return false
    }
    if (entry.favorite === true || previous?.favorite) clean.favorite = true
    if (!commit([clean, ...items.value.filter((item) => item !== previous)])) return false
    if (workflowId && clean.favorite) savedNames.set(workflowId, clean.title)
    return true
  }

  function toggleFavorite(entry: WorkflowTemplate) {
    const previous = find(entry.title)
    if (!previous || !matches(previous, entry)) return save({ ...entry, favorite: true })
    const next = workflowTemplate(previous)
    if (previous.favorite) delete next.favorite
    else next.favorite = true
    return commit(items.value.map((item) => (item === previous ? next : item)))
  }

  function remove(title: string) {
    return commit(items.value.filter((item) => item.title !== title))
  }

  return {
    items,
    favorites,
    unavailable,
    error,
    find,
    matches,
    titleFor,
    save,
    toggleFavorite,
    remove
  }
})
