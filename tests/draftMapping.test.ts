import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createPlayRegistry, playAdapter } from '@shared/gameAssets/adapters/play'
import {
  blankBuild,
  BuildKernel,
  mapBuildInputs,
  parseBuild,
  selectLoadout
} from '@shared/gameAssets/build/kernel'
import { analyzeDraft, type DraftJob } from '@shared/gameAssets/draft/analysis'
import { draftInputChoices } from '@shared/gameAssets/draft/process'
import { parseDraft, validateDraft } from '@shared/gameAssets/draft/validate'
import { blankEconomy } from '@shared/gameAssets/economy/templates'
import { validateLevels } from '@shared/gameAssets/levels/validate'
import {
  blankNumerical,
  parseNumerical,
  sampleNumerical
} from '@shared/gameAssets/simulation/numeric'

function fixture(id = 'puzzle', stat = 'moves', metric = 'points', effect = 'extra') {
  const numerical = blankNumerical(id)
  numerical.id = id
  numerical.inputs = [
    { id: stat, name: stat, value: 1, min: 0, max: 100 },
    { id: 'goal', name: 'Goal', value: 1 },
    { id: 'decoration', name: 'Decoration', value: 0 }
  ]
  numerical.formulas = [{ id: metric, name: metric, formula: stat + ' * 2' }]
  numerical.processes = [
    {
      id: 'finish',
      name: 'Finish',
      locals: [],
      steps: [],
      until: 1,
      success: metric + ' >= goal',
      maxIterations: 1
    }
  ]
  if (id === 'race') {
    numerical.processes[0] = {
      id: 'finish',
      name: 'Reach the goal by the deadline',
      locals: [{ id: 'position', name: 'Position', initial: 0 }],
      steps: [{ name: 'Drive', set: { position: 'position + speed' } }],
      until: 'position >= goal',
      success: 'position >= goal',
      maxIterations: 2
    }
  }
  if (id === 'farm') {
    numerical.formulas[0]!.formula = 'min(3, water) * min(3, water)'
    numerical.processes[0]!.success = 'yieldAmount >= goal'
  }
  return {
    draft: {
      schema: 'draft@1',
      evidence: 'synthetic',
      source: 'Test',
      name: 'Offers',
      offer: 2,
      take: 1,
      cost: 0,
      budget: 0,
      refreshes: 0,
      cards: [
        { id: 'cosmetic', rank: 3, effects: { color: 1 } },
        { id: 'boost', tags: ['bonus'], effects: { [effect]: 2 } }
      ],
      groups: {
        start: [
          ['boost', 1],
          ['cosmetic', 1]
        ]
      },
      pools: { run: [{ group: 'start' }] },
      simulation: { process: 'finish', inputs: { [effect]: stat }, level: { unlock: 'goal' } }
    },
    run: { seed: 874, pool: 'run', tag: 'bonus' },
    samples: 32,
    battle: {
      project: { lang: 'en', seed: 7, economy: blankEconomy('en'), numerical },
      level: { id: 'track', unlock: 6 }
    }
  } satisfies DraftJob
}

describe('declarative draft simulation', () => {
  it('can compose new modes and rejects ambiguous rules without affecting the global registry', () => {
    const adapter = { id: 'match3', rules: { defaultSlots: { booster: 2 } } }
    const registry = createPlayRegistry(adapter)
    expect(registry.playAdapter('match3')).toBe(adapter)
    expect(registry.playAdapter()?.id).toBe('generic')
    expect(playAdapter('match3')).toBeUndefined()
    for (const id of ['generic', 'constructor', 'match3', '/path'])
      expect(() => createPlayRegistry(adapter, { id })).toThrow()
    const trial = playAdapter('intl')!.trial!
    expect(() => createPlayRegistry({ id: 'one', trial }, { id: 'two', trial })).toThrow(/trial/)
  })

  it.each([
    ['puzzle', 'moves', 'points', 'extra'],
    ['race', 'speed', 'distance', 'turbo'],
    ['farm', 'water', 'yieldAmount', 'rain']
  ])('maps %s effects and level inputs without a game-specific mode', (...keys) => {
    const job = fixture(...keys)
    const saved = JSON.stringify(job)
    const result = analyzeDraft(job)
    expect(result.warning).toBeUndefined()
    const picks = result.stats
      .find((s) => s.policy === 'random')!
      .cards.find((c) => c.id === 'boost')!.picks
    expect(picks).toBeGreaterThan(0)
    expect(picks).toBeLessThan(job.samples)
    expect(result.comparison).toEqual({
      baseline: 0,
      wins: { priority: 0, tag: job.samples, random: picks }
    })
    expect(result.part).toBeUndefined()
    expect(analyzeDraft({ ...job, draft: parseDraft(JSON.stringify(job.draft)) })).toEqual(result)
    expect(JSON.stringify(job)).toBe(saved)
  })

  it('matches the independent numerical baseline for the repository arena and choice fixtures', () => {
    const read = (file: string) =>
      readFileSync(new URL('../examples/game-build/' + file, import.meta.url), 'utf8')
    const numerical = parseNumerical(read('arena.numerical.json'))
    const build = parseBuild(read('arena.build.json'))
    const draft = parseDraft(read('choices.draft.json'))
    draft.simulation = { process: 'arena', inputs: { attack: 'powerA', hp: 'lifeA' } }
    const project = { ...fixture().battle.project, numerical, build }
    const level = { id: 'wall', trial: { kind: 'duel' as const, opponent: 'wall' } }
    const run = { pool: draft.defaultPool!, seed: 812 }
    const samples = 32
    const job = { draft, run, battle: { project, level }, samples }
    const engine = new BuildKernel(build)
    const inputs = mapBuildInputs(
      build,
      engine.resolve(),
      engine.resolve(selectLoadout(build, 'wall'))
    )
    const baseline = sampleNumerical({ ...numerical, seed: run.seed, runs: samples }, inputs, 0)
    const result = analyzeDraft(job)
    expect(result.warning).toBeUndefined()
    expect(result.comparison?.baseline).toBe(baseline.results[0]!.rate * samples)
    expect(result.comparison?.wins.priority).toBeGreaterThanOrEqual(result.comparison!.baseline)
    level.trial.opponent = 'missing'
    const invalid = analyzeDraft(job)
    expect(invalid.comparison).toBeUndefined()
    expect(invalid.warning).toMatch(/loadout/i)
  })

  it('caps combined process and policy cost before sampling expensive processes', () => {
    const job = fixture()
    job.samples = 1024
    job.battle.project.numerical.processes[0]!.maxIterations = 4096
    const result = analyzeDraft(job)
    expect(result.comparison).toBeUndefined()
    expect(result.warning).toMatch(/batch too large/)
    expect(result.stats).toHaveLength(3)
  })

  it('adds effects to the selected build and protects both loadouts from level overrides', () => {
    const job = fixture()
    const build = blankBuild()
    build.attributes.push({ id: 'potential', name: 'Potential', value: 2 })
    build.bindings.self.moves = 'potential'
    const project = { ...job.battle.project, build }
    const level = { id: 'level', unlock: 8 }
    const report = analyzeDraft({ ...job, battle: { project, level } })
    expect(report.comparison?.baseline).toBe(0)
    expect(report.comparison?.wins.tag).toBe(job.samples)
    expect(draftInputChoices(project, 'finish')?.level.map((q) => q.id)).toEqual(['goal'])
    build.bindings.other.goal = 'potential'
    expect(draftInputChoices(project, 'finish')?.level).toEqual([])
    const invalid = analyzeDraft({ ...job, battle: { project, level } })
    expect(invalid.warning).toMatch(/bound level input/)
    expect(invalid.comparison).toBeUndefined()
    expect(invalid.stats).toEqual(report.stats)
  })

  it('preserves pick statistics on missing data, disconnected inputs, and out-of-range effects', () => {
    const job = fixture()
    const initial = analyzeDraft(job)
    const cases = [
      { ...job, battle: { ...job.battle, level: { id: 'missing' } } },
      {
        ...job,
        draft: { ...job.draft, simulation: { process: 'finish', inputs: { extra: 'decoration' } } }
      },
      {
        ...job,
        draft: { ...job.draft, simulation: { process: 'missing', inputs: { extra: 'moves' } } }
      }
    ]
    for (const example of cases) {
      const report = analyzeDraft(example)
      expect(report.warning).toBeTruthy()
      expect(report.comparison).toBeUndefined()
      expect(report.stats).toEqual(initial.stats)
    }
    job.battle.project.numerical.inputs[0]!.max = 2
    const failed = analyzeDraft(job)
    expect(failed.warning).toMatch(/range/)
    expect(failed.comparison).toBeUndefined()
    expect(failed.stats).toEqual(initial.stats)
  })

  it('rejects conflicting, unknown and executable-looking fields in saved mappings', () => {
    const { draft } = fixture()
    const valid = draft.simulation
    for (const change of [
      { inputs: {} },
      { inputs: { unknown: 'moves' } },
      { inputs: { extra: 'moves', color: 'moves' } },
      { level: { unlock: 'moves' } },
      { level: { id: 'goal' } },
      { inputs: { extra: 'constructor' } },
      { callback: 'fn' }
    ])
      expect(() => validateDraft({ ...draft, simulation: { ...valid, ...change } })).toThrow()
    for (const mode of ['intl', 'toString', '../module'])
      expect(() => validateDraft({ ...draft, mode })).toThrow()
    const set = { schema: 'levels@1', name: 'Test', source: 'Test', evidence: 'synthetic' }
    for (const trial of [
      null,
      { kind: 'part' },
      { kind: 'constructor' },
      { kind: 'custom', property: 1, element: 2 }
    ])
      expect(() => validateLevels({ ...set, levels: [{ id: 'a', trial }] })).toThrow(/trial/)
  })
})
