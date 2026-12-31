import { createSSRApp, effectScope, h, nextTick, ref, shallowRef, toRaw } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankBuild, buildLimits } from '@shared/gameAssets/build/kernel'
import type { BuildDocument, BuildReport, DuelCell } from '@shared/gameAssets/build/types'
import { blankNumerical } from '@shared/gameAssets/simulation/numeric'
import { catalogPage } from '@renderer/components/dive/machinations/build/catalogPage'
import { indexedMatrix, useDuelReplay } from '@renderer/components/dive/machinations/build/matrix'
import { setupBuild } from '@renderer/components/dive/machinations/build/state'
import { nextId, pushHistory } from '@renderer/components/dive/machinations/simulation/editor'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'en' } }) }))

async function open(doc: BuildDocument) {
  let editor!: ReturnType<typeof setupBuild>
  const persist = vi.fn()
  const app = createSSRApp({
    setup() {
      editor = setupBuild(
        () => JSON.stringify(doc),
        () => undefined,
        persist
      )
      return () => h('div')
    }
  })
  await renderToString(app)
  return { editor, persist }
}

describe('large build editor', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps a full catalog and the last matching item accessible through bounded pages', async () => {
    const source = ref(
      Array.from({ length: buildLimits.components }, (_, i) => ({ id: 'item' + (i + 1) }))
    )
    const filter = ref('')
    const scope = effectScope()
    try {
      const { page, pages, rows, reveal } = scope.run(() => catalogPage(source, 64, [filter]))!
      expect(pages.value).toBe(64)
      expect(rows.value).toHaveLength(64)
      expect(nextId('item', source.value)).toBe('item4097')
      reveal(4095)
      expect(rows.value.at(-1)?.id).toBe('item4096')
      source.value.splice(4032)
      await nextTick()
      expect(page.value).toBe(63)
      expect(rows.value.at(-1)?.id).toBe('item4032')
      filter.value = 'item1'
      await nextTick()
      expect(page.value).toBe(1)
      expect(rows.value[0]?.id).toBe('item1')
    } finally {
      scope.stop()
    }
  })

  it('does not replace the current plan when saving a candidate to a full project', async () => {
    const d = blankBuild()
    d.loadouts = Array.from({ length: buildLimits.loadouts }, (_, i) => ({
      id: 'set' + (i + 1),
      name: 'Plan ' + i,
      picks: {}
    }))
    d.slots = [
      { id: 'a', name: 'A', capacity: 64, min: 0 },
      { id: 'b', name: 'B', capacity: 63, min: 0 }
    ]
    const { editor, persist } = await open(d)
    expect(editor.canAdd('loadouts')).toBe(false)
    expect(editor.canAdd('slots', editor.doc.slots[0])).toBe(false)
    editor.saveCandidate({ picks: { a: ['x'] }, score: 20, spent: 1 })
    editor.commit()
    expect(editor.doc).toEqual(d)
    expect(persist).not.toHaveBeenCalled()
    expect(editor.canAdd('slots')).toBe(true)
    editor.add('slots')
    expect(editor.canAdd('slots')).toBe(false)
    expect(editor.error).toBe('')
  })

  it('updates inputs, selected tiers and the first effect context after a nested edit and undo', async () => {
    const d = blankBuild()
    d.slots = [{ id: 'slot', name: 'Slot', min: 0, capacity: 1 }]
    d.attributes = [{ id: 'power', name: 'Power', value: 2 }]
    d.components = [
      {
        id: 'gem',
        name: 'Gem',
        cost: 1,
        limit: 1,
        tags: ['arc'],
        slots: [],
        effects: [{ target: 'power', op: 'add', amount: 3 }]
      }
    ]
    d.synergies = [
      {
        id: 'arc',
        name: 'Arc',
        match: 'any',
        stack: 'all',
        scope: 'selected',
        members: [],
        tags: ['arc'],
        tiers: [{ count: 1, effects: [{ target: 'power', op: 'multiply', amount: 2 }] }]
      }
    ]
    const { editor, persist } = await open(d)
    expect(editor.resolved?.attributes.power).toBe(2)
    editor.insert('gem')
    editor.commit()
    expect(editor.resolved?.attributes.power).toBe(10)
    expect(editor.resolved?.matches[0]?.tiers).toEqual([1])
    const effect = toRaw(editor.doc.synergies[0]!.tiers[0]!.effects[0]!)
    const inspect = vi.fn()
    editor.kernel!.resolve(undefined, false, inspect, new Set([effect]))
    expect(inspect).toHaveBeenCalledExactlyOnceWith(
      effect,
      expect.objectContaining({ power: 5, matched: 1 })
    )
    editor.doc.components[0]!.tags.length = 0
    editor.commit()
    expect(editor.resolved?.attributes.power).toBe(5)
    expect(JSON.parse(editor.serialized)).toEqual(persist.mock.lastCall![0])
    editor.undo()
    expect(editor.resolved?.attributes.power).toBe(10)
    editor.redo()
    expect(editor.resolved?.attributes.power).toBe(5)
  })

  it('bounds history by both size and count while keeping one large undo', () => {
    const past = ['aaa', 'bb', 'c']
    expect(pushHistory(past, 'xx', 60, 5)).toEqual(['bb', 'c', 'xx'])
    expect(pushHistory(past, 'xx', 2)).toEqual(['c', 'xx'])
    expect(pushHistory(past, 'oversized', 60, 1)).toEqual(['oversized'])
    expect(past).toEqual(['aaa', 'bb', 'c'])
  })

  it('indexes all 4032 directional matrix cells and suppresses incompatible baselines', () => {
    const d = Array.from({ length: 64 }, (_, i) => 'p' + i)
    const matrix = d.flatMap((row) =>
      d.filter((c) => c !== row).map((column) => ({ row, column, points: 0.25 }))
    )
    const doc = { seed: 2, runs: 10, matrix } as BuildReport
    const index = indexedMatrix(doc, doc)
    expect(index.mean('p4')).toBe(0.25)
    expect(index.previous('p63', 'p62')).toBe(matrix.at(-1))
    expect(indexedMatrix(doc, { ...doc, seed: 4 }).previous('p63', 'p62')).toBeUndefined()
    expect(indexedMatrix(doc, { ...doc, runs: 7 }).previous('p63', 'p62')).toBeUndefined()
  })

  it('cancels old matrix traces and discards late results from another seed', async () => {
    const workers: Runner[] = []
    class Runner {
      postMessage = vi.fn()
      terminate = vi.fn()
      onmessage?: (event: unknown) => void
      constructor() {
        workers.push(this)
      }
    }
    vi.stubGlobal('Worker', Runner)
    const scope = effectScope()
    const pair = shallowRef({ row: 'a', column: 'b' } as DuelCell)
    const scene = {
      page: 'matrix',
      report: { seed: 4294967295 },
      numerical: blankNumerical(),
      serialized: JSON.stringify(blankBuild())
    }
    const seed = ref(0)
    try {
      const { trace, replayPending } = scope.run(() =>
        useDuelReplay(scene as unknown as Parameters<typeof useDuelReplay>[0], pair, seed)
      )!
      seed.value++
      await nextTick()
      expect(workers[0]!.terminate).toHaveBeenCalled()
      expect(workers[1]!.postMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ seed: 7918, row: 'a', column: 'b' })
      )
      workers[0]!.onmessage!({ data: { trace: { seed: 4294967295 } } })
      expect(trace.value).toBeUndefined()
      expect(replayPending.value).toBe(true)
      workers[1]!.onmessage!({ data: { trace: { seed: 7918 } } })
      expect(trace.value?.seed).toBe(7918)
      expect(replayPending.value).toBe(false)
    } finally {
      scope.stop()
    }
  })
})
