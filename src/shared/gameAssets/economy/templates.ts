import { economyLabels } from '../../i18n/locales/economy'
import type { EconomyModule, EconomyPlan, Parameter, Resource, Scope } from './model'
import { port } from './plan'

export type TemplateId = 'defense' | 'factory' | 'market' | 'draft' | 'empty'
export type Locale = 'zh' | 'en'
export const templateIds: TemplateId[] = ['defense', 'factory', 'market', 'draft', 'empty']

/** Bilingual domain data, not live game configuration. */
export function blankEconomy(locale: Locale = 'zh'): EconomyPlan {
  const l = economyLabels(locale)
  return {
    schema: 'economy@1',
    id: 'model',
    title: l.customEconomy,
    revision: '1',
    resources: [],
    modules: [{ id: 'root', name: l.gameEconomy, ports: [] }],
    params: [],
    scenarios: [],
    settings: { ticks: 30, ticksPerDay: 10, daysPerPeriod: 3, players: 1, seed: 2026, runs: 10 },
    rules: [],
    milestones: [],
    drivers: []
  }
}

export function economyTemplate(id: TemplateId, locale: Locale = 'zh'): EconomyPlan {
  const l = economyLabels(locale)
  const plan: EconomyPlan = {
    schema: 'economy@1',
    id,
    title: '',
    revision: 'example-1',
    resources: [],
    modules: [],
    params: [],
    scenarios: [],
    settings: { ticks: 30, ticksPerDay: 10, daysPerPeriod: 3, players: 1, seed: 2026, runs: 10 },
    rules: [],
    milestones: [],
    drivers: []
  }
  function resource(
    key: string,
    name: string,
    kind: Resource['kind'],
    scope: Scope,
    initial = 0,
    unit: string = l.pcs,
    extra: Partial<Resource> = {}
  ) {
    plan.resources.push({
      id: key,
      name,
      unit,
      scope,
      kind,
      initial,
      evidence: 'assumed',
      ...extra
    })
  }
  function module(
    key: string,
    name: string,
    parent = 'root',
    inputs: string[] = [],
    outputs: string[] = [],
    description = ''
  ): EconomyModule {
    const mod = {
      id: key,
      name,
      parent,
      description,
      ports: [...inputs.map((k) => port('in', k)), ...outputs.map((k) => port('out', k))]
    }
    plan.modules.push(mod)
    return mod
  }
  function param(
    key: string,
    name: string,
    value: number,
    min = 0,
    max = 100,
    step = 1,
    unit = ''
  ): Parameter {
    const p = { key, name, value, min, max, step, unit, evidence: 'assumed' as const }
    plan.params.push(p)
    return p
  }
  plan.modules.push({ id: 'root', name: l.gameEconomy, ports: [] })
  if (id === 'empty') {
    plan.title = l.customEconomy
    resource('gold', l.gold, 'currency', 'player', 0)
    module('source', l.dailyGrant)
    module('sink', l.dailySpend)
    plan.rules = [
      {
        id: 'grant',
        module: 'source',
        name: l.grantGold,
        at: 0,
        every: 10,
        postings: [{ resource: 'gold', amount: 10 }]
      },
      {
        id: 'spend',
        module: 'sink',
        name: l.spendGold,
        at: 1,
        every: 10,
        postings: [{ resource: 'gold', amount: -6 }]
      }
    ]
  } else if (id === 'factory') {
    plan.title = l.factoryProductionDelivery
    module('mine', l.mining)
    module('factory', l.factory)
    module('furnace', l.smelting, 'factory')
    module('workshop', l.assembly, 'factory')
    module('store', l.sales)
    plan.states = [
      { id: 'batches', name: l.smeltCount, scope: 'player', kind: 'counter', initial: 0 }
    ]
    resource('ore', l.ore, 'material', 'player', 0, l.t)
    resource('ingot', l.steel, 'material', 'player', 0, l.bars)
    resource('part', l.parts, 'item', 'player')
    resource('cash', l.cash, 'currency', 'player', 0, l.credits, { precision: 2 })
    param('yieldRate', l.orePerShift, 3, 1, 20)
    param('unitPrice', l.salePrice, 25, 0, 1000)
    plan.rules = [
      {
        id: 'mining',
        name: l.mineOre,
        module: 'mine',
        at: 0,
        every: 2,
        until: 20,
        postings: [{ resource: 'ore', amount: 'yieldRate' }]
      },
      {
        id: 'smelt',
        name: l.smeltABatch,
        module: 'furnace',
        at: 0,
        every: 2,
        until: 22,
        when: 'ore>=3',
        delay: 2,
        postings: [
          { resource: 'ore', amount: -3 },
          { resource: 'ingot', amount: 2 }
        ],
        emit: 'smelted',
        effects: [{ state: 'batches', op: 'add', value: 1 }]
      },
      {
        id: 'assemble',
        name: l.assemblePart,
        module: 'workshop',
        at: 0,
        on: 'smelted',
        delay: 3,
        postings: [
          { resource: 'ingot', amount: -2 },
          { resource: 'part', amount: 1 }
        ],
        emit: 'shipped'
      },
      {
        id: 'sell',
        name: l.sellPart,
        module: 'store',
        at: 0,
        on: 'shipped',
        postings: [
          { resource: 'part', amount: -1 },
          { resource: 'cash', amount: 'unitPrice' }
        ]
      }
    ]
    plan.scenarios = [{ id: 'shortage', name: l.oreShortage, params: { yieldRate: 2 } }]
  } else if (id === 'market') {
    plan.title = l.marketTradeFees
    plan.settings.players = 4
    module('market', l.marketplace)
    module('market_trade', l.orderMatching, 'market', ['gold', 'goods'], ['gold', 'goods'])
    module('supply', l.suppliers)
    resource('gold', l.gold, 'currency', 'player', 100, l.coins, { precision: 2 })
    resource('goods', l.materials, 'material', 'player', 1)
    param('unitPrice', l.price, 20, 1, 500)
    param('taxPct', l.tax, 5, 0, 100, 1, '%')
    param('volume', l.lotsPerOrder, 1, 1, 10)
    plan.drivers.push({ kind: 'market', module: 'market' })
    plan.rules = [
      {
        id: 'supply',
        name: l.gatherMaterials,
        module: 'supply',
        at: 4,
        every: 4,
        postings: [{ resource: 'goods', amount: 1 }]
      }
    ]
    plan.scenarios = [{ id: 'noTax', name: l.noFee, params: { taxPct: 0 } }]
  } else if (id === 'draft') {
    plan.title = l.draftSharedPool
    plan.settings.players = 6
    module('draft', l.sharedPool)
    module('draft_draw', l.roundRobinDraft, 'draft', ['stock', 'gold'], ['held'])
    module('draft_return', l.elimination, 'draft', ['held'], ['stock'])
    module('stipend', l.income)
    resource('stock', l.availableCards, 'item', 'world', 12, l.cards)
    resource('held', l.ownedCards, 'item', 'player', 0, l.cards)
    resource('gold', l.gold, 'currency', 'player', 10)
    param('cost', l.cardPrice, 2, 1, 20)
    param('eliminateEvery', l.eliminationInterval, 5, 1, 30)
    plan.drivers.push({ kind: 'draft', module: 'draft' })
    plan.rules = [
      {
        id: 'stipend',
        name: l.income,
        module: 'stipend',
        at: 1,
        every: 2,
        postings: [{ resource: 'gold', amount: 1 }]
      }
    ]
    plan.scenarios = [{ id: 'expensive', name: l.higherPrice, params: { cost: 6 } }]
  } else {
    plan.title = l.guardianEventProgression
    plan.settings = {
      ticks: 180,
      ticksPerDay: 180,
      daysPerPeriod: 1,
      players: 1,
      seed: 2026,
      runs: 20
    }
    module('events', l.liveEvents)
    module('road', l.guardians, 'events', [], [], l.guardianDescription)
    module('road_entry', l.entryRetry, 'road', ['free', 'tiger'], ['fruit'])
    module('road_shop', l.shopFormation, 'road', ['fruit', 'benchKey', 'pill'], []).ports.push(
      port('out', 'team', 'attribute')
    )
    module(
      'road_battle',
      l.combat,
      'road',
      ['stone', 'rewind', 'energy'],
      ['fruit', 'energy']
    ).ports.push(port('in', 'team', 'attribute'), port('out', 'bestWave', 'metric'))
    module(
      'road_rewards',
      l.milestonesPass,
      'road',
      [],
      ['flowers', 'peach', 'water', 'jade', 'seal', 'choice']
    ).ports.push(port('in', 'bestWave', 'metric'))
    module('road_rank', l.ranking, 'road', [], ['compass']).ports.push(
      port('in', 'bestWave', 'metric')
    )
    module(
      'road_offers',
      l.optionalPack,
      'road',
      [],
      ['tiger', 'benchKey', 'stone', 'pill', 'rewind']
    ).ports.push(port('in', 'budget', 'policy'))
    // Keep opposite-direction formation and fruit signals in separate lanes.
    for (const [index, part] of [
      'offers',
      'battle',
      'rewards',
      'entry',
      'shop',
      'rank'
    ].entries()) {
      const block = plan.modules.find((m) => m.id === 'road_' + part)!
      block.x = 30 + (index % 3) * 298
      block.y = 34 + Math.floor(index / 3) * 222
    }
    module('growth', l.progression)
    module('shape', l.soulGrowth, 'growth', ['flowers'])
    module('tree', l.treeUpgrades, 'growth', ['water', 'peach'])
    resource('free', l.freeEntries, 'quota', 'day', 2, l.entries)
    for (const [key, name] of [
      ['tiger', l.entrySeal],
      ['benchKey', l.benchKey],
      ['pill', l.upgradePill],
      ['stone', l.chargeStone],
      ['rewind', l.rewindBox]
    ] as const)
      resource(key, name, 'item', 'period')
    resource('fruit', l.fruit, 'currency', 'run', 3)
    resource('energy', l.energy, 'energy', 'run', 0, l.pts, { capacity: 100, overflow: 'clip' })
    resource('flowers', l.orangeFlowers, 'material', 'player', 0, l.flowers)
    resource('jade', l.jade, 'currency', 'player')
    resource('water', l.treeWater, 'material', 'player')
    resource('peach', l.peaches, 'material', 'player')
    resource('seal', l.insigniaBags, 'item', 'player')
    resource('compass', l.compasses, 'item', 'player')
    resource('choice', l.selector, 'item', 'player')
    param('refreshCost', l.refreshCost, 1, 1, 20)
    param('victoryFruit', l.fruitOnVictory, 1, 0, 20)
    param('candidates', l.shopOffers, 4, 1, 10)
    param('boardSize', l.boardSlots, 6, 2, 16)
    param('peachEvery', l.peachInterval, 4, 1, 30)
    param('risk', l.baseFailureChance, 1, 0, 100, 0.5, '%')
    param('difficulty', l.difficultyPerWave, 0.37, 0, 5, 0.01, '%')
    param('bossRisk', l.bossRisk, 9, 0, 100, 1, '%')
    param('refreshes', l.refreshLimit, 2, 0, 8)
    param('reserve', l.fruitReserve, 1, 0, 20)
    param('target', l.goalWave, 50, 1, 1000)
    param('maxTries', l.attemptsPerPeriod, 3, 1, 100)
    param('useRewindAt', l.rewindFromWave, 25, 1, 1000)
    param('packCost', l.packPrice, 6, 1, 999)
    param('soulCost', l.growthCost, 30, 1, 1000)
    param('spendRewards', l.useRewardsInProgression, 0, 0, 1)
    plan.scenarios = [
      { id: 'careful', name: l.conserveFruit, params: { reserve: 2, refreshes: 1 } },
      { id: 'pack', name: l.onePack, budget: 6, params: { reserve: 0 } },
      { id: 'replay', name: l.replay454050, params: {}, replay: [45, 40, 50] },
      { id: 'growth', name: l.useRewards, params: { spendRewards: 1 }, replay: [45, 40, 50] }
    ]
    plan.milestones = [2, 3, 5, 5, 5, 10].map((flowers, i) => ({
      id: 'wave' + (25 + 5 * i),
      threshold: 25 + i * 5,
      grants: { flowers }
    }))
    // Only the aggregate of the non-flower items is known. Avoid inventing their earlier distribution.
    plan.milestones.push(
      {
        id: 'total50',
        threshold: 50,
        grants: { peach: 780, water: 180, jade: 530, seal: 20, choice: 1 }
      },
      { id: 'podium', track: 'rank', threshold: 3, grants: { compass: 1 } }
    )
    plan.drivers.push({ kind: 'defense', module: 'road' })
    plan.rules = [
      {
        id: 'soul',
        module: 'shape',
        name: l.spendOnGrowth,
        on: 'claimed',
        at: 0,
        when: 'spendRewards && flowers>=soulCost',
        postings: [{ resource: 'flowers', amount: '-soulCost' }]
      },
      {
        id: 'upgrade',
        module: 'tree',
        name: l.treeUpgrade,
        on: 'claimed',
        at: 0,
        when: 'spendRewards && water>=1 && peach>=1',
        postings: [
          { resource: 'water', amount: -1 },
          { resource: 'peach', amount: -1 }
        ]
      }
    ]
  }
  plan.settings.track = {
    defense: 'flowers',
    factory: 'cash',
    market: 'gold',
    draft: 'stock',
    empty: 'gold'
  }[id]
  return plan
}
