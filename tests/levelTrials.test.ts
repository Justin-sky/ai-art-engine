import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { recognizeGame } from '@shared/gameAssets/analysis/catalog'
import { createAnalysis } from '@shared/gameAssets/analysis/project'
import { scanRepository } from '@shared/gameAssets/analysis/repository'
import { blankBuild, selectLoadout } from '@shared/gameAssets/build/kernel'
import { simulateEconomy } from '@shared/gameAssets/economy/experiment'
import { duelLevels, runLevelProcess, runLevelTrial } from '@shared/gameAssets/levels/trials'
import { freeProcessInputs, trialProject } from '@shared/gameAssets/levels/processInputs'
import type { Level } from '@shared/gameAssets/levels/types'
import { validateLevels } from '@shared/gameAssets/levels/validate'
import { sampleNumerical } from '@shared/gameAssets/simulation/numeric'
import { createFlightNumbers } from '../scripts/lib/flightNumerical'

async function xddq() {
  const files = ['xddq.build.json', 'xddq.numerical.json'].map((path) => {
    const bytes = readFileSync(new URL('../examples/game-build/' + path, import.meta.url))
    return { path, size: bytes.length, read: async () => bytes }
  })
  const inventory = await scanRepository('XDDQ', files)
  return createAnalysis(recognizeGame('寻道大千', 'zh'), 'zh', inventory)
}

describe('explicit temporary process mappings', () => {
  it('runs only the selected process, keeping the active loadout and project intact', () => {
    const p = createAnalysis(recognizeGame('Example', 'en', '', ['turn']), 'en')
    p.numerical.inputs.push(
      { id: 'gate', name: 'Gate', min: 0, max: 100, value: 0 },
      { id: 'waves', name: 'Waves', value: 0 }
    )
    p.numerical.processes.push({
      id: 'custom',
      name: 'Gate',
      locals: [],
      steps: [],
      until: 1,
      maxIterations: 2,
      success: 'gate==50 && waves==3 && powerA>powerB'
    })
    const saved = JSON.stringify(p)
    const ctx = trialProject(p, 'en')
    const rows = [
      { field: 'hp', input: 'gate' },
      { field: 'waveCount', input: 'waves' }
    ] as const
    const level = { id: '01', hp: 50, waveCount: 3 }
    const r = runLevelProcess(ctx, level, 'custom', [...rows])
    expect(r.rate).toBe(1)
    expect(r.loadout).toBe(selectLoadout(p.build!).name)
    expect(r.applied.map((v) => v.value)).toEqual([50, 3])
    expect(r.applied.every((v) => v.referenced)).toBe(true)
    expect(runLevelProcess(ctx, level, 'play_turn', [rows[0]]).applied[0]!.referenced).toBe(false)
    expect(runLevelProcess(ctx, { ...level, hp: 51 }, 'custom', [...rows]).rate).toBe(0)
    expect(freeProcessInputs(ctx, 'custom').map((v) => v.id)).not.toContain('powerA')
    expect(() => runLevelProcess(ctx, level, 'custom', [])).toThrow(/Missing input/)
    expect(() =>
      runLevelProcess(ctx, level, 'custom', [{ field: 'attack', input: 'gate' }])
    ).toThrow(/Missing level/)
    expect(() => runLevelProcess(ctx, level, 'custom', [{ field: 'hp', input: 'powerA' }])).toThrow(
      /bound/
    )
    expect(() => runLevelProcess(ctx, level, 'custom', [rows[0], rows[0]])).toThrow(/duplicate/)
    expect(() => runLevelProcess(ctx, { ...level, hp: 101 }, 'custom', [...rows])).toThrow(/range/)
    expect(JSON.stringify(p)).toEqual(saved)
  })
})

describe('derived loadout opponents', () => {
  it('compares two independent opponents from the title-only idle template', () => {
    const p = createAnalysis(recognizeGame('寻道大千', 'zh'), 'zh')
    const set = duelLevels(p)!
    expect(set.evidence).toBe('synthetic')
    expect(set.levels).toHaveLength(3)
    const reports = set.levels
      .filter((l) => l.id !== p.build!.active)
      .map((l) => runLevelTrial(p, l))
    expect(reports).toHaveLength(2)
    expect(reports[0]!.opponent).not.toBe(reports[1]!.opponent)
    for (const r of reports) {
      expect(r.process).toBe('play_idle')
      expect(r.wins + r.draws + r.losses).toBe(r.games)
      expect(r.economy!.attempts).toBeGreaterThan(0)
      expect(r.economy!.balances.map((x) => x.id)).toEqual(['tickets', 'tokens'])
    }
  })

  it('uses the eight loaded XDDQ builds without inventing a campaign or reranking by score', async () => {
    const p = await xddq()
    const set = duelLevels(p)!
    validateLevels(set)
    expect(set.evidence).toBe('synthetic')
    expect(set.levels).toHaveLength(8)
    expect(set.levels.every((l) => !l.requires && l.hp && l.attack && l.defense)).toBe(true)
    const opponent = set.levels.find((l) => l.id === 'evade1')!
    expect(opponent.trial).toEqual({ kind: 'duel', opponent: 'evade1' })
    const saved = JSON.stringify(p)
    const first = runLevelTrial(p, opponent)
    // Acceptance fixture from docs/XDDQ_ACCEPTANCE.md, including reversed seats.
    expect(first).toMatchObject({
      kind: 'duel',
      seed: 2026,
      process: 'duel',
      games: 256,
      maxSteps: 15,
      wins: 2,
      losses: 249,
      draws: 5,
      rate: 2 / 256
    })
    expect(first.meanSteps).toBeGreaterThan(0)
    expect(first.meanSteps).toBeLessThanOrEqual(first.maxSteps)
    expect(runLevelTrial(p, set.levels[0]!, 'evade1')).toMatchObject({
      wins: 249,
      losses: 2,
      draws: 5,
      meanSteps: first.meanSteps
    })
    const mirror = runLevelTrial(p, opponent, 'evade1')
    expect(mirror.wins).toBe(mirror.losses)
    expect(JSON.stringify(p)).toBe(saved)
    selectLoadout(p.build!).picks.mount = ['resistEvade']
    expect(runLevelTrial(p, opponent)).toMatchObject({ wins: 63, draws: 87, losses: 106 })
  })

  it('feeds the selected pair to the economy in a separate seeded session', async () => {
    const p = await xddq()
    p.seed = 955
    const level = duelLevels(p)!.levels.find((l) => l.id === 'counter2')!
    const before = JSON.stringify(p)
    const r = runLevelTrial(p, level, 'burst2')
    const expected = simulateEconomy(
      { ...p.economy, simulation: { ...p.economy.simulation!, build: { opponent: 'counter2' } } },
      { build: { ...p.build!, active: 'burst2' }, numerical: p.numerical, seed: p.seed, limit: 0 }
    )
    expect(r.economy!.attempts).toBeGreaterThan(0)
    expect(r.economy!.wins).toBe(expected.metrics['process.attempt.success'])
    expect(r.economy!.balances.map((v) => v.closing)).toEqual(
      expected.balances.map((v) => v.closing)
    )
    expect(r).toEqual(runLevelTrial(p, level, 'burst2'))
    expect(JSON.stringify(p)).toBe(before)
  })

  it('handles generic mapped combat and skips unbound models or invalid loadouts', () => {
    const p = createAnalysis(recognizeGame('Example', 'en', '', ['turn']), 'en')
    const level = duelLevels(p)!.levels[1]!
    p.economy.id = 'flightEconomy'
    expect(runLevelTrial(p, level).economy).toBeUndefined()
    p.economy.simulation = undefined
    expect(runLevelTrial(p, level).economy).toBeUndefined()
    expect(() => runLevelTrial(p, level, 'deleted')).toThrow(/Unknown active loadout/)
    p.build!.loadouts[1]!.picks = {}
    expect(duelLevels(p)!.levels[1]!.trial).toBeUndefined()
    expect(() => runLevelTrial(p, level)).toThrow(/Invalid opponent/)
    p.build!.bindings.other = {}
    expect(duelLevels(p)).toBeUndefined()
    expect(duelLevels({ ...p, build: undefined })).toBeUndefined()
  })
})

const part: Level = {
  id: '10001',
  power: 3000,
  hp: 49800,
  attack: 236,
  defense: 0,
  trial: { kind: 'part', property: 210101, element: 2, contacts: 99999 }
}
function flight() {
  const p = createAnalysis(recognizeGame('flight', 'en', '', ['shooter']), 'en')
  // Populate unrelated inputs to catch leaking opponent or prior-stage defaults.
  p.numerical = createFlightNumbers(undefined, { opponentHp: 1, enemyHp: 1, stagePassed: 1 })
  const build = blankBuild()
  build.attributes.push({ id: 'gun', name: 'Gun', value: 100 })
  build.bindings.self.equipAtk = 'gun'
  build.slots.push({ id: 'gun', name: 'Gun', min: 0, capacity: 1 })
  build.components.push({
    id: 'upgrade',
    name: 'Upgrade',
    tags: [],
    slots: ['gun'],
    limit: 1,
    cost: 0,
    effects: [{ target: 'gun', op: 'add', amount: 10000 }]
  })
  build.loadouts.push({ id: 'strong', name: 'Strong', picks: { gun: ['upgrade'] } })
  p.build = build
  return p
}
describe('INTL representative part', () => {
  it('recomputes from live inputs and the selected build, with the same stream as numerical analysis', () => {
    const p = flight()
    p.seed = 321
    const saved = JSON.stringify(p)
    const expected = sampleNumerical(
      { ...p.numerical, seed: p.seed },
      {
        enemyHp: part.hp!,
        opponentHp: 0,
        stagePassed: 0
      },
      0
    ).results[0]!
    const base = runLevelTrial(p, part)
    expect(base).toMatchObject({
      kind: 'part',
      process: 'flight',
      games: 64,
      maxSteps: 320,
      expectedDamage: 385,
      contacts: 130,
      rate: expected.rate,
      meanSteps: expected.meanSteps
    })
    expect(base.notes.join(' ')).toContain('not a level clear rate')
    const upgraded = runLevelTrial(p, part, 'strong')
    expect(upgraded.expectedDamage!).toBeGreaterThan(base.expectedDamage!)
    expect(upgraded.contacts!).toBeLessThan(base.contacts!)
    expect(upgraded.wins).toBe(upgraded.games)
    expect(JSON.stringify(p)).toBe(saved)
  })

  it('never uses the first-stage reward plan for another stage or fills missing enemy data', () => {
    const p = flight()
    p.economy.id = 'flightEconomy'
    p.economy.simulation = {
      schema: 'simulation@1',
      processes: [{ rule: 'attempt', process: 'flight' }]
    }
    p.economy.rules = p.economy.rules.filter((r) => r.id !== 'offline')
    expect(runLevelTrial(p, part, 'strong').economy!.attempts).toBeGreaterThan(0)
    const later = runLevelTrial(p, { ...part, id: '10002', hp: 1e12, attack: 0 })
    expect(later.economy).toBeUndefined()
    expect(later.timeouts).toBe(later.games)
    expect(later.wins).toBe(0)
    expect(() => runLevelTrial(p, { ...part, hp: undefined })).toThrow(/Incomplete target/)
    expect(() => runLevelTrial(p, { id: '10099' })).toThrow(/No linked encounter/)
  })
})
