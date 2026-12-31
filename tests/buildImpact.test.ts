import { readFileSync } from 'node:fs'
import { effectScope, nextTick, reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BuildKernel, parseBuild } from '@shared/gameAssets/build/kernel'
import { analyzeBuild, measureImpact, traceDuel } from '@shared/gameAssets/build/analyze'
import { classifyLoadout } from '@shared/gameAssets/build/archetypes'
import { parseNumerical } from '@shared/gameAssets/simulation/numeric'
import { regroupReport, renameBuildId } from '@renderer/components/dive/machinations/build/state'
import {
  compareImpact,
  impactKey,
  snapshotImpact,
  useLiveMatch
} from '@renderer/components/dive/machinations/build/impact'

function arena() {
  const file = (which: string) =>
    readFileSync(
      new URL('../examples/game-build/arena.' + which + '.json', import.meta.url),
      'utf8'
    )
  return { doc: parseBuild(file('build')), numerical: parseNumerical(file('numerical')) }
}

describe('live loadout, synergy and formula integration', () => {
  it('reuses only comparable results when regrouping and keeps the pinned report immutable', () => {
    const { doc, numerical } = arena()
    doc.settings.runs = 4
    const original = analyzeBuild(doc, { numerical })
    const updated = structuredClone(doc)
    updated.loadouts[0]!.archetype = 'gale'
    const regrouped = regroupReport(doc, updated, original)!
    expect(regrouped.archetypes).toEqual(analyzeBuild(updated, { numerical }).archetypes)
    expect(regrouped.matrix).toBe(original.matrix)
    expect(regrouped.search).toBe(original.search)
    expect(original.archetypes?.rows[0]?.members).toEqual(['blaze'])
    updated.active = 'wind'
    const switched = regroupReport(doc, updated, original)!
    expect(switched.active.id).toBe('wind')
    expect(switched.search).toBeUndefined()
    updated.components[0]!.cost = 2
    expect(regroupReport(doc, updated, original)).toBeUndefined()
  })
  it('matches every matrix result and the first seeded replay, including seat reversals', () => {
    const { doc, numerical } = arena()
    doc.settings.runs = 5
    const report = analyzeBuild(doc, { numerical, search: false })
    expect(report.matrix).toHaveLength(12)
    expect(report.archetypes?.rows).toHaveLength(3)
    for (const cell of report.matrix) {
      doc.active = cell.row
      const sample = measureImpact(doc, numerical, cell.column)
      expect(sample.cell).toEqual(cell)
      expect(sample.trace).toEqual(traceDuel(doc, numerical, doc.active, cell.column))
    }
  })

  it('carries an equipment swap through classification, tiers, mapped inputs, damage and wins', () => {
    const { doc, numerical } = arena()
    const plan = doc.loadouts[0]!
    const key = impactKey(doc, numerical, 'wall')
    const pre = new BuildKernel(doc).resolve()
    const first = measureImpact(doc, numerical, 'wall')
    const pin = snapshotImpact(key, pre, first)
    expect(classifyLoadout(doc, plan)?.id).toBe('ember')
    expect(pin.tiers.emberBond).toEqual([2, 3])
    expect(first.trace.inputs.powerA).toBe(pre.attributes.power)
    plan.picks.weapon = ['blade']
    plan.picks.relic = ['crest', 'wing']
    const post = new BuildKernel(doc).resolve()
    expect(classifyLoadout(doc, plan)?.id).toBe('gale')
    expect(post.matches.find((m) => m.id === 'emberBond')?.tiers).toEqual([])
    expect(post.matches.find((m) => m.id === 'galeBond')?.tiers).toEqual([2, 3])
    const next = measureImpact(doc, numerical, 'wall')
    expect(impactKey(doc, numerical, 'wall')).toBe(key)
    expect(next.cell.rate).not.toBe(first.cell.rate)
    expect(next.trace.inputs.powerA).toBe(post.attributes.power)
    const changes = compareImpact(pin, next, numerical, numerical.processes[0]!)
    expect(changes.map((v) => v.id)).toEqual(
      expect.arrayContaining(['powerA', 'chanceA', 'damageA'])
    )
    expect(pin.tiers.emberBond).toEqual([2, 3])
    expect(impactKey(doc, numerical, 'mixed')).not.toBe(key)
    doc.settings.seed++
    expect(impactKey(doc, numerical, 'wall')).not.toBe(key)
  })

  it('keeps all draws separate and refuses invalid loadouts or unbound trials', () => {
    const { doc, numerical } = arena()
    doc.bindings.draw = 1
    const sample = measureImpact(doc, numerical, 'wall')
    expect(sample.cell).toMatchObject({ points: 0.5, draws: 256, rate: 0 })
    expect(sample.trace.draw).toBe(true)
    expect(() => measureImpact(doc, numerical, doc.active)).toThrow(/different/)
    doc.loadouts[1]!.picks.weapon = []
    expect(() => measureImpact(doc, numerical, 'wall')).toThrow(/Invalid loadout/)
    doc.bindings.other = {}
    expect(() => measureImpact(doc, numerical, 'wind')).toThrow(/Bind both/)
  })

  it('does not rename a function when renaming a variable or accept ambiguous variable IDs', () => {
    const { doc } = arena()
    renameBuildId(doc, 'attributes', 'power', 'max')
    doc.score = 'max (max-spent,0)'
    const original = new BuildKernel(doc).resolve().score
    renameBuildId(doc, 'attributes', 'max', 'min')
    expect(doc.score).toBe('max (min-spent,0)')
    expect(new BuildKernel(doc).resolve().score).toBe(original)
    for (const id of ['d6', 'D20', 'spent', 'tier']) {
      expect(() => renameBuildId(doc, 'attributes', 'min', id)).toThrow()
    }
    expect(doc.attributes[0]?.id).toBe('min')
    renameBuildId(doc, 'attributes', 'min', 'd6_damage')
    expect(new BuildKernel(doc).resolve().score).toBe(original)
  })
})

describe('live preview worker lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  it('clears stale values immediately, cancels superseded samples and ignores late messages', async () => {
    vi.useFakeTimers()
    const workers: MockWorker[] = []
    class MockWorker {
      terminate = vi.fn()
      postMessage = vi.fn()
      onmessage?: (ev: unknown) => void
      constructor() {
        workers.push(this)
      }
    }
    vi.stubGlobal('Worker', MockWorker)
    const scene = reactive({
      ...arena(),
      opponent: 'wall',
      l: (k: string) => k,
      error: '',
      linkError: ''
    })
    const scope = effectScope()
    const panel = reactive({ visible: true })
    try {
      const live = scope.run(() =>
        useLiveMatch(scene as unknown as Parameters<typeof useLiveMatch>[0], () => panel.visible)
      )!
      const stale = { data: { sample: { cell: { rate: 0.1 } } } }
      vi.advanceTimersByTime(300)
      workers[0]!.onmessage!(stale)
      expect(live.sample.value?.cell.rate).toBe(0.1)
      scene.doc.components[0]!.cost = 2
      await nextTick()
      expect(live.sample.value).toBeUndefined()
      vi.advanceTimersByTime(300)
      scene.numerical.formulas[0]!.formula = 1
      await nextTick()
      expect(workers[1]!.terminate).toHaveBeenCalled()
      workers[1]!.onmessage!(stale)
      expect(live.sample.value).toBeUndefined()
      vi.advanceTimersByTime(300)
      expect(workers[2]!.postMessage).toHaveBeenCalledTimes(1)
      workers[2]!.onmessage!({ data: { sample: { cell: { rate: 0.9 } } } })
      expect(live.sample.value?.cell.rate).toBe(0.9)
      scene.opponent = 'mixed'
      await nextTick()
      live.enabled.value = false
      await nextTick()
      vi.advanceTimersByTime(300)
      expect(workers).toHaveLength(3)
      expect(live.sample.value).toBeUndefined()
      panel.visible = false
      live.enabled.value = true
      await nextTick()
      vi.advanceTimersByTime(300)
      expect(workers).toHaveLength(3)
    } finally {
      scope.stop()
    }
  })
})
