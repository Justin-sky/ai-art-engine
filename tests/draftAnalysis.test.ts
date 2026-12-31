import { describe, expect, it } from 'vitest'
import { blankBuild } from '@shared/gameAssets/build/kernel'
import { analyzeDraft, type DraftJob } from '@shared/gameAssets/draft/analysis'
import { blankEconomy } from '@shared/gameAssets/economy/templates'
import { runLevelTrial } from '@shared/gameAssets/levels/trials'
import { createFlightNumbers } from '../scripts/lib/flightNumerical'

function fixture() {
  const build = blankBuild()
  build.attributes.push({ id: 'weapon', name: 'Weapon', value: 100 })
  build.bindings.self.equipAtk = 'weapon'
  // Deliberately different panel defaults, project seed and sample count. The draft
  // should take the equipped weapon, target and comparison seed for the baseline.
  const numerical = createFlightNumbers(undefined, {
    equipAtk: 999999,
    enemyHp: 1,
    opponentHp: 1,
    stagePassed: 1
  })
  const cards: DraftJob['draft']['cards'] = [
    { id: 'charge', rank: 10, effects: { power: 10000 } },
    { id: 'boost', tags: ['damage'], effects: { atk: 2000000 } }
  ]
  return {
    draft: {
      schema: 'draft@1',
      mode: 'intl',
      name: 'Battle comparison',
      source: 'Test',
      evidence: 'synthetic',
      offer: 2,
      take: 1,
      budget: 0,
      refreshes: 0,
      cost: 0,
      cards,
      groups: {
        g: [
          ['boost', 1],
          ['charge', 1]
        ]
      },
      pools: { pool: [{ group: 'g' }] }
    },
    run: { pool: 'pool', seed: 874, tag: 'damage' },
    samples: 16,
    battle: {
      project: { lang: 'en', numerical, build, economy: blankEconomy('en'), seed: 42 },
      level: {
        id: '10001',
        power: 3000,
        hp: 49800,
        attack: 236,
        defense: 0,
        trial: { kind: 'part', property: 210101, element: 2 }
      }
    }
  } satisfies DraftJob
}

describe('draft effects on a single final-wave part', () => {
  it('matches the equipped, no-pick trial with common combat seeds and counts the baseline once', () => {
    const job = fixture()
    const saved = JSON.stringify(job)
    const { project, level } = job.battle
    const before = runLevelTrial(
      { ...project, seed: job.run.seed, numerical: { ...project.numerical, runs: job.samples } },
      level
    )
    const r = analyzeDraft(job)
    expect(before.wins).toBeGreaterThan(0)
    expect(before.wins).toBeLessThan(job.samples)
    expect(r.part?.baseline).toBe(before.wins)
    // Item 16 is not a global attack buff.
    expect(r.part?.wins.priority).toBe(before.wins)
    expect(r.part?.wins.tag).toBe(job.samples)
    expect(r.warning).toBeUndefined()
    expect(JSON.stringify(job)).toBe(saved)
  })

  it('applies the bonus per draw rather than using a mean panel for the random policy', () => {
    const job = fixture()
    job.battle.level.hp = 1000000
    const report = analyzeDraft(job)
    const random = report.stats.find((s) => s.policy === 'random')!
    const boosts = random.cards.find((c) => c.id === 'boost')!.picks
    expect(boosts).toBeGreaterThan(0)
    expect(boosts).toBeLessThan(job.samples)
    expect(report.part).toEqual({
      baseline: 0,
      wins: { priority: 0, random: boosts, tag: job.samples }
    })
    expect(analyzeDraft(job)).toEqual(report)
  })

  it('drops the entire combat comparison if a later strategy exceeds a model input bound', () => {
    const job = fixture()
    job.draft.cards[1]!.effects!.atk = 1e10
    const result = analyzeDraft(job)
    expect(result.warning).toMatch(/range.*atk/i)
    expect(result.part).toBeUndefined()
    expect(result.stats).toEqual(analyzeDraft({ ...job, battle: undefined }).stats)
  })

  it('reports a missing target or invalid loadout without losing offer statistics', () => {
    const job = fixture()
    const { project, level } = job.battle
    const missing = analyzeDraft({
      ...job,
      battle: { project, level: { ...level, trial: undefined } }
    })
    expect(missing.warning).toMatch(/target/i)
    expect(missing.part).toBeUndefined()
    project.build.slots.push({ id: 'required', name: 'Required', min: 1, capacity: 1 })
    const invalid = analyzeDraft(job)
    expect(invalid.warning).toMatch(/loadout/i)
    expect(invalid.part).toBeUndefined()
    expect(invalid.stats).toEqual(missing.stats)
  })

  it('provides draft statistics alone without a battle or when using a generic pool', () => {
    const job = fixture()
    const noBattle = analyzeDraft({ ...job, battle: undefined, run: { pool: 'pool', seed: 123 } })
    expect(noBattle.stats.map((s) => s.policy)).toEqual(['priority', 'random'])
    expect(noBattle.warning).toBeUndefined()
    expect(noBattle.part).toBeUndefined()
    const generic = analyzeDraft({ ...job, draft: { ...job.draft, mode: 'generic' } })
    expect(generic.stats).toHaveLength(3)
    expect(generic.part).toBeUndefined()
    expect(generic.warning).toBeUndefined()
  })
})
