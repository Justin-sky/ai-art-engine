import { describe, it, expect } from 'vitest'
import { createNodeFromType } from '../src/shared/graph'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { createAnalysis, parseProject } from '../src/shared/gameAssets/analysis/project'
import { projectNodes } from '../src/renderer/src/components/dive/machinations/analysis/projectNodes'
import { levelCanvasProject } from '../src/renderer/src/components/dive/machinations/analysis/levelCanvas'
import { gridPath, inspectLevels } from '../src/shared/gameAssets/levels/analyze'
import { validateLevels } from '../src/shared/gameAssets/levels/validate'
import type { Level, LevelSet } from '../src/shared/gameAssets/levels/types'
import { resolveLevels } from '../src/shared/gameAssets/levels/resolve'
import { parseDraft } from '../src/shared/gameAssets/draft/validate'
import draftExample from '../examples/game-build/choices.draft.json'

const fixture = (levels: Level[]): LevelSet => ({
  schema: 'levels@1',
  evidence: 'configured',
  name: 'Route',
  source: 'stages.csv',
  levels
})
describe('level graph checks', () => {
  it('checks all prerequisites including cycles, downstream locks, missing keys and duplicates', () => {
    const set = fixture([
      { id: 'a', power: 10 },
      { id: 'b', requires: ['a'], power: 15 },
      { id: 'c', requires: ['a', 'b'] },
      { id: 'loop', requires: ['c', 'loop2'] },
      { id: 'loop2', requires: ['loop'] },
      { id: 'child', requires: ['loop'] },
      { id: 'absent', requires: ['x'] },
      { id: 'd' },
      { id: 'd' },
      { id: 'ambiguous', requires: ['d'] }
    ])
    const { next, prev, issues } = inspectLevels(set)
    expect(next[0]).toEqual([1, 2])
    expect(prev[2]).toEqual([0, 1])
    expect(issues.map((i) => i.code)).toEqual([
      'jump',
      'blocked',
      'blocked',
      'blocked',
      'missing',
      'duplicate',
      'duplicate',
      'ambiguous'
    ])
    expect(inspectLevels(set, 51).issues.some((i) => i.code === 'jump')).toBe(false)
  })
  it('handles long linear series without recursion or implicit dependencies', () => {
    const set = fixture(
      Array.from({ length: 20000 }, (_, i) => ({
        id: String(i),
        requires: i ? [String(i - 1)] : []
      }))
    )
    validateLevels(set)
    expect(inspectLevels(set).issues).toEqual([])
    set.levels.push({ id: 'overflow' })
    expect(() => validateLevels(set)).toThrow()
  })
  it('keeps four-way paths inside row boundaries and reports gaps in chronology', () => {
    const events = [
      { id: '01', time: 3 },
      { id: '02', time: 1 }
    ]
    const grid = { rows: ['##S', 'E##'] }
    const set = fixture([
      { id: 'a', events, map: grid, waveCount: 3 },
      { id: 'b', events }
    ])
    validateLevels(set)
    expect(gridPath(grid)).toEqual([])
    expect(gridPath({ rows: ['S#.', '..E'] })).toEqual([0, 3, 4, 5])
    expect(inspectLevels(set).issues.map((i) => i.code)).toEqual([
      'mismatch',
      'order',
      'wall',
      'reused',
      'order',
      'reused'
    ])
  })
  it.each([
    { map: { rows: ['S..', 'E'] } },
    { map: { rows: ['S.S'] } },
    { events: [{ id: 'x', groups: [{ id: 'b' }] }] },
    { trial: { kind: 'duel' } },
    { waveCount: -1 },
    { requires: [''] }
  ])('refuses invalid nested levels %j', (invalid) => {
    const p = createAnalysis(recognizeGame('test', 'en'), 'en')
    expect(() =>
      parseProject(JSON.stringify({ ...p, levels: fixture([{ id: 'ok', ...invalid } as Level]) }))
    ).toThrow()
  })
})
describe('level model handoff', () => {
  it('round-trips custom levels through project JSON and all three linked node entry points', async () => {
    const p = createAnalysis(recognizeGame('寻道大千', 'zh'), 'zh')
    const data = fixture([
      { id: '01', power: 90 },
      { id: 'boss', requires: ['01'], events: [{ id: 'boss1' }] }
    ])
    data.draft = parseDraft(JSON.stringify(draftExample))
    p.levels = data
    expect(() =>
      parseProject(
        JSON.stringify({
          ...p,
          levels: { ...data, draft: { ...data.draft, take: 5 } }
        })
      )
    ).toThrow()
    expect(await resolveLevels(parseProject(JSON.stringify(p)))).toEqual(data)
    const root = createNodeFromType('game.numerical', { x: 0, y: 0 })
    const { nodes, edges } = projectNodes(p, root, [root])
    expect(nodes).toHaveLength(3)
    for (const node of nodes) {
      const copy = levelCanvasProject(node.id, nodes, edges, 'zh')!
      expect(copy.build?.id).toBe(p.build?.id)
      expect(copy.economy.id).toBe(p.economy.id)
      expect(copy.numerical.id).toBe(p.numerical.id)
      expect(copy.levels).toEqual(data)
      expect(parseProject(JSON.stringify(copy)).levels).toEqual(data)
    }
    expect(levelCanvasProject(nodes[1]!.id, nodes, [], 'zh')).toBeUndefined()
    expect(levelCanvasProject(nodes[0]!.id, nodes, [], 'zh')!.build).toBeUndefined()
    expect(nodes[1]!.params.gameLevelsJson).toBeUndefined()
  })
})
