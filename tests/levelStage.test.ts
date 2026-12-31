import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseProject } from '@shared/gameAssets/analysis/project'
import { canPick, prepareDraftSequence } from '@shared/gameAssets/draft/kernel'
import { prepareStage, stageHasDraws, type StageJob } from '@shared/gameAssets/levels/stage'
import { compareStages } from '@shared/gameAssets/levels/stageComparison'
import { validateLevels } from '@shared/gameAssets/levels/validate'

function read(file: string) {
  return readFileSync(new URL('../examples/game-build/' + file, import.meta.url), 'utf8')
}
function fixture(name = 'watch', index = 0) {
  const project = parseProject(read('stages/' + name + '.analysis.json'))
  const level = project.levels!.levels[index]!
  const draft = project.levels!.draft!
  return {
    project,
    level,
    draft,
    run: { pool: draft.defaultPool!, seed: project.seed, tag: draft.cards[0]!.tags![0]! }
  }
}

describe('ordered stage processes and draft events', () => {
  it('reuses one inventory for every allowed N and M, with no dependency on IDs or source names', () => {
    const { draft, run } = fixture()
    draft.cards = Array.from({ length: 12 }, (_, i) => ({ id: '00/道具-' + i, rank: i }))
    draft.groups = { '1': draft.cards.map((c) => [c.id, 1]) }
    draft.pools.route = [{ group: '1' }]
    for (let offer = 1; offer <= 12; offer++) {
      for (let take = 1; take <= offer; take++) {
        const seq = prepareDraftSequence(draft, run, [
          { source: '门票', offer, take },
          { source: '补给-α', group: '1', offer: 12, take: 12 }
        ])
        const session = seq.begin(42, 'priority')
        const a = session.draw(),
          b = session.draw()
        expect(a.offer).toHaveLength(offer)
        expect(a.selected).toHaveLength(take)
        expect(b.offer).toHaveLength(12 - take)
        expect(b.selected).toHaveLength(12 - take)
        expect(new Set(session.trace.selected).size).toBe(12)
      }
    }
  })

  it.each(['watch', 'tiles', 'market'])(
    'replays paired comparisons without modifying the %s project',
    (name) => {
      const job = fixture(name)
      const saved = JSON.stringify(job.project)
      const samples = 64
      const report = compareStages({ ...job, samples })
      const sim = prepareStage(job)
      expect(report.rows.map((r) => r.policy)).toEqual(['off', 'priority', 'random', 'tag'])
      for (const row of report.rows) {
        expect(row.clear + row.failed + row.limit).toBe(samples)
        expect(row.steps.at(-1)!.clear).toBe(row.clear)
        expect(row.low).toBeLessThanOrEqual(row.rate + 1e-12)
        expect(row.high).toBeGreaterThanOrEqual(row.rate - 1e-12)
        expect(row.clear - report.rows[0]!.clear).toBe(row.gained - row.lost)
        expect(row.samples.map((s) => s.seed)).toEqual(report.rows[0]!.samples.map((s) => s.seed))
        for (const [i, s] of row.steps.entries()) {
          expect(s.reached).toBe(i ? row.steps[i - 1]!.clear : samples)
          expect(s.reached).toBe(s.clear + s.failed + s.limit)
        }
        expect(row.sources.reduce((n, s) => n + s.picks, 0)).toBe(
          row.samples.reduce((n, s) => n + s.picks, 0)
        )
        for (const sample of row.samples) {
          const result = sim.play(row.policy, sample.seed)
          expect(result.status).toBe(sample.status)
          if (!result.draft) continue
          const moves = result.draft.steps.map(({ refresh, selected, random }) => ({
            refresh,
            selected,
            random
          }))
          const again = sim.play('manual', sample.seed, { moves })
          expect(again).toEqual({ ...result, policy: 'manual' })
          const owned = new Map<string, number>()
          for (const draw of result.draft.steps) {
            expect(new Set(draw.offer).size).toBe(draw.offer.length)
            for (const id of [...draw.history.flat(), ...draw.offer])
              expect(owned.get(id) ?? 0).toBeLessThan(
                job.draft.cards.find((c) => c.id === id)!.limit ?? 1
              )
            for (const id of draw.selected) owned.set(id, (owned.get(id) ?? 0) + 1)
          }
          expect(result.draft.spent).toBeLessThanOrEqual(job.draft.budget)
        }
      }
      expect(report.rows[1]!.clear).toBeGreaterThan(report.rows[0]!.clear)
      expect(JSON.stringify(job.project)).toBe(saved)
    }
  )

  it('applies only new deltas to carried state and leaves the combat stream independent', () => {
    const job = fixture()
    const { draft, level } = job
    draft.groups.core = [['patch', 1]]
    draft.groups.crate = [['patch', 1]]
    const sim = prepareStage(job)
    const a = sim.play('priority')
    const b = sim.play('off')
    expect(a.draft?.steps.map((s) => [s.index, s.source, s.selected])).toEqual([
      [0, '升级', ['patch']],
      [-1, '修理箱', ['patch']],
      [1, '升级', []]
    ])
    expect(a.draft?.steps[2]?.filtered).toEqual([{ id: 'patch', reason: 'limit' }])
    expect(a.frames[0]?.inputs?.wall).toBe(level.hp)
    expect(a.frames[1]?.inputs?.wall).toBe(a.frames[0]!.outputs!.life! + 8)
    expect(a.frames[2]?.inputs?.wall).toBe(a.frames[1]!.outputs!.life)
    expect(a.frames.map((f) => f.seed)).toEqual(b.frames.map((f) => f.seed))
    expect(sim.play('priority')).toEqual(a)
    expect(sim.play('random').draft?.selected).toEqual(['patch', 'patch'])
    const row = compareStages({ ...job, samples: 10 }).rows[1]!
    expect(row.sources.find((s) => s.source === '升级')).toMatchObject({
      draws: 20,
      picks: 10,
      empty: 10
    })
  })

  it('handles manual cross-source picks, combined slot restrictions, refresh fees and rollback', () => {
    const { draft, run } = fixture()
    const plan = prepareDraftSequence(draft, run, [
      { source: '箱', group: 'crate', offer: 4, take: 2, refreshes: 2 },
      { source: '游商', group: 'crate', refreshGroup: 'core' },
      { source: '下一轮' }
    ])
    const manual = plan.begin(12, 'manual')
    const step = manual.draw(undefined, 1)
    expect(step.index).toBe(-1)
    expect(step.required).toBe(2)
    expect(canPick(draft, manual.trace, ['shell'], 'patch')).toBe(true)
    expect(() => manual.draw()).toThrow(/pending/)
    const replay = plan.begin(12, 'manual')
    replay.draw({ selected: ['shell', 'patch'], refresh: 1 })
    const next = replay.draw({ selected: [], refresh: 1 })
    expect(next.index).toBe(-1)
    expect(next.group).toBe('core')
    expect(next.spent).toBe(2)
    expect(next.canRefresh).toBe(false)
    expect(next.offer).not.toContain('shell')
    expect(() => replay.draw({ selected: [], refresh: 1 })).toThrow(/budget/)
    const retry = plan.begin(12, 'manual')
    retry.draw({ selected: ['shell', 'patch'], refresh: 2 })
    expect(retry.draw({ selected: [], refresh: 0 }).canRefresh).toBe(false)
    expect(retry.draw().index).toBe(0)
    const over = plan.begin(12, 'manual')
    expect(() => over.draw({ selected: ['patch', 'patch'], refresh: 0 })).toThrow(/conflicting/)
  })

  it('pauses before a decision and never grants later rewards on failure or timeout', () => {
    const job = fixture('tiles')
    const play = prepareStage(job).play
    const first = play('manual')
    expect(first.status).toBe('pending')
    expect(first.draft?.current).toMatchObject({ required: 2, source: '工具台' })
    expect(first.frames).toHaveLength(1)
    const auto = play('priority')
    expect(auto.draft?.steps[0]?.selected).toHaveLength(2)
    expect(auto.draft?.steps[1]?.selected).toHaveLength(1)
    const partial = play('manual', job.run.seed, { moves: [auto.draft!.steps[0]!] })
    expect(partial.draft?.current?.source).toBe('连锁奖励')
    const process = job.project.numerical.processes[0]!
    process.success = 0
    const failure = prepareStage(job).play('priority')
    expect(failure.status).toBe('failed')
    expect(failure.draft?.steps).toHaveLength(1)
    expect(failure.frames).toHaveLength(2)
    process.until = '(score >= quota || iteration >= moves) && iteration < 0'
    process.success = 1
    const timeout = compareStages({ ...job, samples: 5 })
    for (const r of timeout.rows) {
      expect(r.limit).toBe(5)
      expect(r.steps[2]!.reached).toBe(0)
      expect(r.clear + r.failed).toBe(0)
    }
    expect(() =>
      prepareStage(job).play('manual', job.run.seed, { moves: auto.draft!.steps })
    ).toThrow(/beyond/)
  })

  it('checks triggers after carry and earlier grants, without consuming a missed draw or replay move', () => {
    const job = fixture('watch')
    const { draft, level } = job
    const steps = level.simulation!.steps
    draft.groups.core = [['patch', 1]]
    draft.groups.crate = [['shell', 1]]
    steps[0]!.after = [
      { source: 'closed', when: 0 },
      { source: 'box', group: 'crate', when: 'wall<30' },
      { source: 'follow', group: 'crate', when: 'shot>=7' }
    ]
    steps[1]!.before = [{ source: 'store', group: 'crate', when: 'shot<7' }]
    const sim = prepareStage(job)
    const a = sim.play('priority')
    expect(a.frames.flatMap((f) => f.missed?.map((x) => x.source) ?? [])).toEqual([
      'closed',
      'store'
    ])
    expect(a.draft?.steps.map((d) => [d.source, d.selected, d.index])).toEqual([
      ['box', ['shell'], -1],
      ['follow', [], -1],
      ['升级', ['patch'], 1]
    ])
    const replay = sim.play('manual', a.seed, { moves: a.draft!.steps })
    expect(replay).toEqual({ ...a, policy: 'manual' })
    expect(sim.play('manual').draft?.current?.source).toBe('box')
    const row = compareStages({ ...job, samples: 32 }).rows[1]!
    expect(row.sources.find((r) => r.source === 'closed')).toMatchObject({
      missed: 32,
      empty: 0,
      draws: 0
    })
    expect(row.sources.find((r) => r.source === 'follow')).toMatchObject({
      missed: 0,
      empty: 32,
      draws: 32
    })
    steps[1]!.before![0]!.when = 'unknown > 0'
    expect(() => prepareStage(job)).toThrow(/unknown variable/)
  })

  it('uses a separate probability stream for each reward opportunity', () => {
    const job = fixture()
    const rule = job.level.simulation!.steps[1]!.before![0]!
    rule.when = 'randint(1,100) <= 50'
    const a = compareStages({ ...job, samples: 128 })
    const stats = a.rows.slice(1).map((r) => r.sources.find((s) => s.source === rule.source)!)
    expect(stats[0]!.draws).toBeGreaterThan(0)
    expect(stats[0]!.missed).toBeGreaterThan(0)
    expect(stats[0]!.missed + stats[0]!.draws).toBe(128)
    expect(new Set(stats.map((s) => s.missed)).size).toBe(1)
    expect(compareStages({ ...job, samples: 128 })).toEqual(a)
  })

  it('reports cross-source hits and resource cost per started run', () => {
    const job = fixture('market', 2)
    const report = compareStages({
      ...job,
      run: { ...job.run, target: 'mill', refresh: 'target' },
      samples: 96
    })
    for (const row of report.rows) {
      expect(row.meanPicks * 96).toBeCloseTo(row.sources.reduce((n, s) => n + s.picks, 0))
      expect(row.meanRefreshes * 96).toBeCloseTo(row.sources.reduce((n, s) => n + s.refreshes, 0))
      expect(row.meanSpent).toBeCloseTo(row.meanRefreshes * job.draft.cost)
      expect(row.targetHits).toBe(row.samples.filter((s) => s.hit).length)
    }
    expect(report.rows[1]!.meanSpent).toBeGreaterThan(0)
    expect(report.rows[1]!.targetHits).toBeGreaterThan(0)
  })

  it('supports several processes without any card, model pack or build', () => {
    const { project, level } = fixture('market', 1)
    delete project.levels!.draft
    expect(stageHasDraws(level)).toBe(false)
    const job = { project, level }
    const r = compareStages({ ...job, samples: 64 })
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]?.sources).toEqual([])
    expect(r.rows[0]?.clear).toBeGreaterThan(0)
    expect(r.rows[0]?.clear).toBeLessThan(64)
    const result = prepareStage(job).play('off')
    expect(result.frames.at(-1)?.process).toBe('audit')
    expect(result.frames[3]?.inputs?.cash).toBe(result.frames[2]?.outputs?.balance)
    expect(() => prepareStage(job).play('random')).toThrow(/policy/)
  })

  it('takes the selected build and an independent opponent as initial values', () => {
    const job: StageJob = {
      project: {
        numerical: JSON.parse(read('arena.numerical.json')),
        build: JSON.parse(read('arena.build.json')),
        seed: 7
      },
      level: {
        id: '001',
        simulation: { opponent: 'wall', steps: [{ id: 'round', process: 'arena' }] }
      },
      loadout: 'wind'
    }
    const first = prepareStage(job).play('off')
    const other = prepareStage({ ...job, loadout: 'blaze' }).play('off')
    expect(first.frames[0]!.inputs!.powerA).not.toBe(other.frames[0]!.inputs!.powerA)
    expect(first.frames[0]!.inputs!.powerB).toBe(other.frames[0]!.inputs!.powerB)
    expect(job.project.build?.active).toBe('blaze')
    expect(() => prepareStage({ ...job, loadout: 'absent' })).toThrow(/loadout/)
  })

  it('does not infer completion from an event list or a single trial', () => {
    const job = fixture()
    delete job.level.simulation
    expect(() => prepareStage(job)).toThrow(/Missing stage simulation/)
    validateLevels(job.project.levels)
  })
  it.each([
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps = []
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[1]!.id = 'entry'
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.event = 'missing'
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.after![0]!.take = 15
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.after![0]!.source = ' '
    },
    (j: ReturnType<typeof fixture>) => {
      Object.assign(j.level.simulation!, { arbitrary: 'code' })
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.initial = { wall: 3 }
    }
  ])('rejects malformed level rules at import %#', (mutate) => {
    const j = fixture()
    mutate(j)
    expect(() => validateLevels(j.project.levels)).toThrow()
    expect(() => parseProject(JSON.stringify(j.project))).toThrow()
  })
  it.each([
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.process = 'missing'
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.carry = { wall: 'wrong' }
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.inputs = { wall: 5 }
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.effects = { 补墙: 'missing' }
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.after![0]!.group = 'missing'
    },
    (j: ReturnType<typeof fixture>) => {
      j.level.simulation!.steps[0]!.after![0]!.take = 4
    },
    (j: ReturnType<typeof fixture>) => {
      j.draft.pools.route!.pop()
    },
    (j: ReturnType<typeof fixture>) => {
      j.draft.cards[0]!.effects = { unknown: 5 }
    }
  ])('rejects disconnected or conflicting bindings before simulation %#', (mutate) => {
    const j = fixture()
    mutate(j)
    expect(() => prepareStage(j)).toThrow()
  })
  it('rejects oversize batches and orphaned decisions', () => {
    const job = fixture()
    for (const samples of [-1, 0, 4097, NaN, 2.1])
      expect(() => compareStages({ ...job, samples })).toThrow()
    expect(() => prepareStage({ ...job, draft: undefined })).toThrow(/draft/)
    expect(() =>
      prepareStage(job).play('off', 1, { moves: [{ selected: [], refresh: 0 }] })
    ).toThrow()
    job.project.numerical.runs = 1
    job.project.numerical.processes[0]!.maxIterations = 4096
    expect(() => compareStages({ ...job, samples: 4096 })).toThrow(/too large/)
  })
})
