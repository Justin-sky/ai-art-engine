import { describe, it, expect } from 'vitest'
import { genres } from '../src/shared/gameAssets/analysis/contract'
import { recognizeGame, genreLabel } from '../src/shared/gameAssets/analysis/catalog'
import { createModels } from '../src/shared/gameAssets/analysis/models'
import { sampleNumerical, NumericalKernel } from '../src/shared/gameAssets/simulation/numeric'
import { simulateEconomy } from '../src/shared/gameAssets/economy/experiment'
import { analyzeBuild, measureImpact } from '../src/shared/gameAssets/build/analyze'

describe('title and gameplay recognition', () => {
  it.each([
    ['寻道大千', 'Xun Dao Da Qian', 'idle'],
    ['梦幻西游', 'Fantasy Westward Journey', 'turn'],
    ['炉石传说', 'Hearthstone', 'card'],
    ['云顶之弈', 'Teamfight Tactics', 'autochess'],
    ['杀戮尖塔', 'Slay the Spire', 'card'],
    ['魔兽世界', 'World of Warcraft', 'mmo'],
    ['原神', 'Genshin Impact', 'action'],
    ['明日方舟', 'Arknights', 'tower'],
    ['三国志・战略版', 'Romance of the Three Kingdoms', 'strategy'],
    ['模拟城市', 'SimCity', 'management'],
    ['王者荣耀', 'Honor of Kings', 'moba'],
    ['无畏契约', 'VALORANT', 'shooter'],
    ['星际争霸II', 'StarCraft II', 'rts'],
    ['我的世界', 'Minecraft', 'sandbox'],
    ['街头霸王6', 'Street Fighter 6', 'fighter'],
    ['极限竞速：地平线5', 'Forza Horizon 5', 'racing'],
    ['节奏大师', 'Rhythm Master', 'rhythm'],
    ['互动小说', 'Interactive fiction', 'story'],
    ['开心消消乐', 'Candy Crush Saga', 'puzzle'],
    ['饥荒', 'Don’t Starve', 'survival'],
    ['实况足球', 'EA Sports FC 25', 'sports']
  ])('%s and %s', (zh, en, genre) => {
    expect(recognizeGame(zh, 'zh').genres[0]).toBe(genre)
    expect(recognizeGame(en, 'en').genres[0]).toBe(genre)
  })
  it('keeps hybrid clues, allows corrections and avoids guessing from short substrings', () => {
    expect(recognizeGame('杀戮尖塔', 'zh').genres).toEqual(['card', 'rogue'])
    expect(recognizeGame('ＭＯＢＡ + 卡牌', 'zh').genres).toEqual(['moba', 'card'])
    expect(recognizeGame('稿件', 'zh', 'Tower defense deckbuilder').genres).toEqual([
      'tower',
      'card'
    ])
    expect(recognizeGame('炉石传说：酒馆战棋', 'zh').genres[0]).toBe('autochess')
    expect(recognizeGame('王者荣耀', 'zh', '', ['sports', 'sports'])).toMatchObject({
      genres: ['sports'],
      source: 'manual'
    })
    expect(recognizeGame('Lollipops and crust', 'en')).toMatchObject({
      genres: ['general'],
      source: 'unknown'
    })
    expect(recognizeGame('无名目', 'zh').reason).toContain('低置信度')
  })
})
describe('editable simulation projects', () => {
  it.each(genres)('%s produces a reproducible simulation and balanced linked ledger', (genre) => {
    const r = recognizeGame('Sample', 'en', '', [genre])
    expect(genreLabel(genre, 'en')).toBeTruthy()
    const m = createModels(r, 'en')
    const { numerical, build, economy } = m
    const kernel = new NumericalKernel(numerical)
    const values = kernel.evaluate()
    for (const key of Object.values(m.bindings)) expect(Number.isFinite(values[key])).toBe(true)
    expect(numerical.inputs.every((x) => x.evidence === 'assumed')).toBe(true)
    const sample = sampleNumerical(numerical)
    expect(sample).toEqual(sampleNumerical(numerical))
    expect(economy.simulation?.snapshot).toBeUndefined()
    const result = simulateEconomy(economy, m)
    expect(result.balances.every((row) => row.difference === 0)).toBe(true)
    expect(result.metrics['process.attempt.attempts']).toBeGreaterThan(0)
    expect(result.metrics['process.attempt.limit']).toBe(0)
    expect(result.simulation?.sources.numerical).toBe('linked')
    if (build) {
      const report = analyzeBuild(build, { numerical, matrix: true, search: true })
      expect(report.matrix).toHaveLength(6)
      expect(
        report.loadouts.every((x) => !x.issues.length && x.matches.some((y) => y.tiers.length))
      ).toBe(true)
      expect(result.simulation?.sources.build).toBe('linked')
      expect(measureImpact(build, numerical, build.loadouts[1]!.id).cell.games).toBeGreaterThan(0)
    } else {
      expect(m.worldKind).not.toMatch(/battle|cards/)
      expect(result.simulation?.sources.build).toBeUndefined()
    }
  })
  it('responds to edited numerical outcomes without stale data or mutation across projects', () => {
    const r = recognizeGame('寻道大千', 'zh')
    const m = createModels(r, 'zh')
    expect(m.build).toBeDefined()
    const wins = createModels(r, 'zh')
    m.numerical.processes[0]!.success = 0
    wins.numerical.processes[0]!.success = 1
    expect(
      simulateEconomy(m.economy, m).balances.find((x) => x.resource === 'tokens')?.issued
    ).toBe(12)
    m.numerical.inputs.find((x) => x.id === 'offlineHours')!.value = 36
    expect(
      simulateEconomy(m.economy, m).balances.find((x) => x.resource === 'tokens')?.issued
    ).toBe(24)
    expect(
      simulateEconomy(wins.economy, wins).balances.find((x) => x.resource === 'tokens')?.issued
    ).toBeGreaterThan(24)
    const deck = createModels(recognizeGame('Slay the Spire', 'en'), 'en')
    expect(deck.numerical.processes[0]?.locals.find((x) => x.id === 'levelA')).toBeTruthy()
    expect(simulateEconomy(deck.economy, deck).simulation?.sources.build).toBe('linked')
  })
  it('includes hand management for hybrid combat without changing the original actions', () => {
    const m = createModels(recognizeGame('Tactics', 'en', '', ['autochess', 'card', 'rogue']), 'en')
    const { numerical, build } = m
    const report = analyzeBuild(build!, { numerical, matrix: true })
    expect(report.matrix).toHaveLength(6)
    expect(numerical.processes[0]?.locals.map((x) => x.id)).toContain('playA')
    expect(numerical.processes[0]?.locals.map((x) => x.id)).toContain('levelA')
  })
})
