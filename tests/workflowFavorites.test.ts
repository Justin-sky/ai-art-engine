import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  instantiateTemplate,
  workflowLibraryTitle,
  WORKFLOW_TEMPLATES_KEY,
  type WorkflowTemplate
} from '@renderer/features/chat/workflowTemplates'
import { useWorkflowTemplates } from '@renderer/stores/workflowTemplates'

const plan: WorkflowTemplate = {
  title: 'Build and review',
  nodes: [
    { title: 'Build', task: 'Build the current project', agent: 'codex' },
    { title: 'Review', task: 'Review changes', agent: 'pi', review: true }
  ]
}
const openLibrary = () => useWorkflowTemplates(createPinia())

describe('workflow favorites', () => {
  beforeEach(() => {
    const data = new Map<string, string>()
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value)
    })
  })

  afterEach(() => {
    setActivePinia(undefined)
    vi.unstubAllGlobals()
  })

  it('shares favorites across projects and keeps the template when unstarred', () => {
    const legacy = { ...plan, title: 'Old template' }
    localStorage.setItem(WORKFLOW_TEMPLATES_KEY, JSON.stringify([legacy]))
    const first = openLibrary()
    expect(first.favorites).toEqual([])
    const run = instantiateTemplate(plan)!
    run.workspace = 'project-A'
    run.nodes[0].result = 'private'
    expect(first.toggleFavorite(run)).toBe(true)
    const second = openLibrary()
    expect(second.favorites).toEqual([{ ...plan, favorite: true }])
    const draft = instantiateTemplate(second.favorites[0])!
    expect(draft).not.toHaveProperty('favorite')
    expect(draft.workspace).toBeUndefined()
    draft.nodes[0].task = 'Only for project B'
    expect(second.matches(second.favorites[0], draft)).toBe(false)
    expect(second.toggleFavorite(second.favorites[0])).toBe(true)
    const reopened = openLibrary()
    expect(reopened.favorites).toEqual([])
    expect(reopened.items).toEqual([plan, legacy])
    expect(reopened.toggleFavorite(legacy)).toBe(true)
    expect(reopened.favorites).toEqual([{ ...legacy, favorite: true }])
    expect(reopened.items).toHaveLength(2)
  })

  it('requires confirmation for a different plan with the same name and keeps its star', () => {
    const library = openLibrary()
    library.toggleFavorite(plan)
    const edited = instantiateTemplate(plan)!
    edited.nodes[1].review = false
    expect(library.toggleFavorite(edited)).toBe(false)
    expect(library.error).toBe('nameConflict')
    expect(openLibrary().favorites[0].nodes[1].review).toBe(true)
    expect(library.save(edited, true)).toBe(true)
    expect(library.error).toBeUndefined()
    const updated = openLibrary()
    expect(updated.items).toHaveLength(1)
    expect(updated.matches(updated.favorites[0], edited)).toBe(true)
  })

  it('refreshes from storage without importing execution data or truthy invalid flags', () => {
    const library = openLibrary()
    const run = instantiateTemplate(plan)!
    run.workspace = 'project-A'
    run.nodes[1].outputs = ['file.txt']
    const saved = [
      { ...run, favorite: true },
      { ...plan, title: 'Invalid flag', favorite: 'yes' }
    ]
    localStorage.setItem(WORKFLOW_TEMPLATES_KEY, JSON.stringify(saved))
    window.dispatchEvent(Object.assign(new Event('storage'), { key: WORKFLOW_TEMPLATES_KEY }))
    expect(library.favorites).toEqual([{ ...plan, favorite: true }])
    expect(library.find('Invalid flag')).not.toHaveProperty('favorite')
  })

  it('tracks a renamed favorite on the original card without linking other runs by title', () => {
    const library = openLibrary()
    library.toggleFavorite(plan)
    const edited = instantiateTemplate(plan)!
    edited.nodes[0].task = 'Run a different build'
    const entry = { ...edited, favorite: true, title: 'New build' }
    expect(library.save(entry, false, edited.id)).toBe(true)
    expect(library.titleFor(edited, 'Workflow')).toBe(entry.title)
    expect(library.titleFor(instantiateTemplate(plan)!, 'Workflow')).toBe(plan.title)
    expect(library.favorites).toHaveLength(2)
    expect(localStorage.getItem(WORKFLOW_TEMPLATES_KEY)).not.toContain(edited.id)
    expect(library.remove(entry.title)).toBe(true)
    expect(library.titleFor(edited, 'Workflow')).toBe(plan.title)
  })

  it('never shows a failed write as saved or overwrites an unreadable library', () => {
    const library = openLibrary()
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota exceeded')
    })
    expect(library.toggleFavorite(plan)).toBe(false)
    expect(library.error).toBe('templateSaveFailed')
    expect(library.items).toEqual([])
    localStorage.setItem(WORKFLOW_TEMPLATES_KEY, '{')
    const damaged = openLibrary()
    expect(damaged.unavailable).toBe(true)
    expect(damaged.toggleFavorite(plan)).toBe(false)
    expect(localStorage.getItem(WORKFLOW_TEMPLATES_KEY)).toBe('{')
  })

  it('uses step names for generic workflow titles and preserves custom titles', () => {
    expect(workflowLibraryTitle({ ...plan, title: 'Workflow' }, 'Workflow')).toBe('Build → Review')
    expect(workflowLibraryTitle(plan, 'Workflow')).toBe(plan.title)
  })
})
