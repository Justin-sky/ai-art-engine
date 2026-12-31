import worldLabels from './worldLabels.json'
import { isKey } from '../simulation/numeric'
import type { Genre, Lang, WorldKind } from './contract'
import type { WorldConfig, WorldUnit } from './worldTypes'

const inputNames: Record<WorldKind, string[]> = {
  battle: ['damage', 'health', 'speed', 'range', 'armor', 'accuracy'],
  race: ['speed', 'acceleration', 'handling'],
  rhythm: ['accuracy', 'reaction', 'window'],
  economy: ['capital', 'price', 'production', 'cost'],
  story: ['trust', 'energy', 'skill'],
  cards: ['damage', 'health', 'energy', 'draw']
}

export const worldRanges: Record<string, [number, number]> = {
  damage: [0, 1e7],
  health: [1, 1e8],
  speed: [0, 4096],
  range: [0, 4096],
  armor: [0, 1e7],
  accuracy: [0, 100],
  acceleration: [0, 4096],
  handling: [0, 100],
  reaction: [-5000, 5000],
  window: [1, 5000],
  capital: [0, 1e9],
  price: [0, 1e6],
  production: [0, 1e5],
  cost: [0, 1e6],
  trust: [0, 100],
  energy: [0, 1e4],
  skill: [0, 100],
  draw: [0, 64]
}
export function worldInputs(kind: WorldKind) {
  if (!Object.hasOwn(inputNames, kind)) throw new Error('Invalid world kind')
  return [...inputNames[kind]]
}
const labels: Record<string, string[]> = worldLabels
export function worldLabel(key: string, lang: Lang) {
  return Object.hasOwn(labels, key) ? labels[key]![lang === 'zh' ? 0 : 1]! : key
}

export function defaultWorld(kind: WorldKind, genre: Genre, lang: Lang): WorldConfig {
  worldInputs(kind)
  const teamSize = ['autochess', 'strategy', 'rts', 'moba', 'mmo'].includes(genre)
    ? 4
    : genre === 'fighter' || genre === 'turn'
      ? 1
      : 2
  const count = kind === 'battle' ? teamSize * 2 : kind === 'race' ? 3 : kind === 'cards' ? 2 : 1
  const units = Array.from({ length: count }, (_, i): WorldUnit => {
    const battle = kind === 'battle'
    const left = battle ? i < teamSize : !i
    const line = battle ? i % teamSize : i
    const tower = genre === 'tower' && left
    return {
      id: 'u' + (i + 1),
      name: worldLabel('defaultUnit', lang) + (i + 1),
      team: battle ? (left ? 'blue' : 'red') : 'team' + (i + 1),
      x: kind === 'race' ? 0 : left ? 12 : 108,
      y: ((line + 1) * 72) / ((battle ? teamSize : count) + 1),
      hp: kind === 'cards' ? 80 : 140,
      damage: kind === 'cards' ? 9 : 25,
      armor: 5,
      speed: kind === 'race' ? 12 - i : tower ? 0 : 3,
      radius: 2,
      range: tower ? 55 : genre === 'shooter' ? 48 : 24,
      period: 4,
      projectileSpeed: genre === 'fighter' ? 0 : 12,
      accuracy: 85,
      ai: line % 2 ? 'weakest' : 'nearest',
      skills: battle ? [line % 2 ? 'aid' : 'surge', 'mark'] : []
    }
  })
  const cfg: WorldConfig = {
    kind,
    ticks: 80,
    width: 120,
    height: 72,
    units,
    walls: [],
    skills: [],
    params: {}
  }
  if (kind === 'battle') {
    if (teamSize > 1) cfg.walls = [{ x: 55, y: 22, width: 10, height: 28 }]
    cfg.skills = [
      {
        id: 'surge',
        name: worldLabel('defaultFocus', lang),
        trigger: 'tick',
        target: 'self',
        cooldown: 9,
        range: 0,
        chance: 100,
        effect: 'buff',
        amount: 6,
        buff: { stat: 'damage', duration: 12, stacks: 2 }
      },
      {
        id: 'aid',
        name: worldLabel('defaultAid', lang),
        trigger: 'tick',
        target: 'ally',
        cooldown: 7,
        range: 36,
        chance: 100,
        effect: 'heal',
        amount: 18
      },
      {
        id: 'mark',
        name: worldLabel('defaultSunder', lang),
        trigger: 'hit',
        target: 'source',
        cooldown: 5,
        range: 70,
        chance: 60,
        effect: 'buff',
        amount: -2,
        buff: { stat: 'armor', duration: 8, stacks: 2 }
      }
    ]
  } else if (kind === 'race') {
    cfg.params = { speed: 12, acceleration: 2, handling: 80 }
    cfg.race = {
      length: 480,
      bends: [
        { at: 110, limit: 7 },
        { at: 210, limit: 6 },
        { at: 340, limit: 8 }
      ]
    }
    if (genre === 'sports') {
      // Short hurdle sprint. Each hurdle has a speed threshold and a handling penalty.
      cfg.ticks = 32
      cfg.race = {
        length: 110,
        bends: Array.from({ length: 10 }, (_, i) => ({ at: 13 + i * 9, limit: 6 }))
      }
      units.forEach((unit, i) => {
        unit.name = worldLabel('defaultRunner', lang) + (i + 1)
      })
    }
  } else if (kind === 'rhythm') {
    cfg.ticks = 32
    cfg.params = { accuracy: 85, reaction: 35, window: 100 }
    cfg.rhythm = {
      lanes: 4,
      notes: Array.from({ length: 32 }, (_, i) => ({
        tick: i + 1,
        lane: (i * 3 + Math.floor(i / 4)) % 4
      }))
    }
  } else if (kind === 'economy') {
    cfg.ticks = 30
    cfg.params = { capital: 150, price: 15, production: 6, cost: 7 }
    cfg.economy = { demand: [3, 5, 7, 6, 9], lead: 2, upkeep: 4, capacity: 30 }
    if (genre === 'survival' || genre === 'sandbox') {
      // Salvage schedules supply raw resources independently of delayed crafting.
      cfg.ticks = 12
      cfg.params = { capital: 15, price: 2, production: 6, cost: 7 }
      cfg.economy =
        genre === 'survival'
          ? { demand: [1, 2, 1], grants: [12, 5, 10, 4], lead: 1, upkeep: 3, capacity: 5 }
          : { demand: [3, 1, 2], grants: [8, 16, 12], lead: 2, upkeep: 0, capacity: 12 }
    }
  } else if (kind === 'story') {
    cfg.params = { trust: 25, energy: 10, skill: 65 }
    cfg.ticks = 12
    cfg.story = {
      start: 'gate',
      nodes: [
        {
          id: 'gate',
          name: worldLabel('defaultGate', lang),
          choices: [
            {
              id: 'help',
              to: 'bridge',
              failure: 'gate',
              minTrust: 0,
              cost: 2,
              difficulty: 70,
              trust: 25,
              reward: 12
            },
            {
              id: 'explore',
              to: 'bridge',
              failure: 'gate',
              minTrust: 0,
              cost: 1,
              difficulty: 95,
              trust: 10,
              reward: 18
            }
          ]
        },
        {
          id: 'bridge',
          name: worldLabel('defaultBridge', lang),
          choices: [
            {
              id: 'cross',
              to: 'home',
              failure: 'gate',
              minTrust: 40,
              cost: 2,
              difficulty: 85,
              trust: 10,
              reward: 30
            },
            {
              id: 'return',
              to: 'gate',
              failure: 'gate',
              minTrust: 0,
              cost: 1,
              difficulty: 0,
              trust: 5,
              reward: 1
            }
          ]
        },
        { id: 'home', name: worldLabel('defaultArrival', lang), choices: [], result: 50 }
      ]
    }
    if (genre === 'puzzle') {
      cfg.params.trust = 3
      cfg.story = {
        start: 'pattern',
        nodes: [
          {
            id: 'pattern',
            name: worldLabel('defaultPattern', lang),
            choices: [
              {
                id: 'inspect',
                to: 'tiles',
                failure: 'pattern',
                minTrust: 0,
                cost: 1,
                difficulty: 65,
                trust: 10,
                reward: 5
              }
            ]
          },
          {
            id: 'tiles',
            name: worldLabel('defaultCipher', lang),
            choices: [
              {
                id: 'align',
                to: 'tiles',
                failure: 'pattern',
                minTrust: 0,
                cost: 1,
                difficulty: 85,
                trust: 7,
                reward: 9
              },
              {
                id: 'solve',
                to: 'exit',
                failure: 'tiles',
                minTrust: 33,
                cost: 1,
                difficulty: 65,
                trust: 0,
                reward: 40
              }
            ]
          },
          { id: 'exit', name: worldLabel('defaultExit', lang), choices: [], result: 30 }
        ]
      }
    }
  } else {
    cfg.params = { damage: 9, health: 80, energy: 3, draw: 2 }
    cfg.ticks = 30
    cfg.cards = {
      handLimit: 5,
      deck: [
        { id: 'jab', name: worldLabel('defaultJab', lang), cost: 1, power: 100, heal: 0, block: 0 },
        {
          id: 'guard',
          name: worldLabel('defaultGuard', lang),
          cost: 1,
          power: 35,
          heal: 0,
          block: 10
        },
        {
          id: 'surge',
          name: worldLabel('defaultBurst', lang),
          cost: 2,
          power: 220,
          heal: 0,
          block: 0
        },
        { id: 'mend', name: worldLabel('defaultMend', lang), cost: 1, power: 0, heal: 12, block: 0 }
      ]
    }
  }
  return cfg
}

function valid(value: unknown, field: string): asserts value {
  if (!value) throw new Error('Invalid world ' + field)
}
function number(value: unknown, min: number, max: number, field: string, integer = false) {
  valid(
    typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max &&
      (!integer || Number.isSafeInteger(value)),
    field
  )
}
function array(value: unknown, limit: number, field: string, min = 0) {
  valid(Array.isArray(value) && value.length >= min && value.length <= limit, field)
}
function unique(items: { id: string; name: string }[], field: string) {
  const ids = new Set<string>()
  for (const row of items) {
    valid(
      row &&
        isKey(row.id) &&
        !ids.has(row.id) &&
        typeof row.name === 'string' &&
        row.name.trim() &&
        row.name.length <= 128,
      field
    )
    ids.add(row.id)
  }
  return ids
}
export function validateInputs(kind: WorldKind, inputs: Record<string, number>) {
  const keys = worldInputs(kind)
  valid(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs')
  for (const [key, value] of Object.entries(inputs)) {
    valid(keys.includes(key), 'input ' + key)
    const [min, max] = worldRanges[key]!
    number(value, min, max, key)
  }
}
export function validateWorld(c: WorldConfig) {
  valid(c, 'config')
  validateInputs(c.kind, c.params)
  number(c.ticks, 1, 600, 'ticks', true)
  number(c.width, 1, 2048, 'width')
  number(c.height, 1, 2048, 'height')
  array(c.units, 32, 'units', 1)
  array(c.walls, 12, 'walls')
  array(c.skills, 64, 'skills')
  unique(c.units, 'unit')
  const skills = unique(c.skills, 'skill')
  for (const wall of c.walls) {
    number(wall.x, 0, c.width, 'wall.x')
    number(wall.y, 0, c.height, 'wall.y')
    number(wall.width, 0.01, c.width - wall.x, 'wall.width')
    number(wall.height, 0.01, c.height - wall.y, 'wall.height')
  }
  for (const u of c.units) {
    valid(isKey(u.team), 'team')
    number(u.x, 0, c.width, 'x')
    number(u.y, 0, c.height, 'y')
    number(u.radius, 0.01, 64, 'radius')
    number(u.hp, 1, 1e8, 'hp')
    number(u.armor, 0, 1e7, 'armor')
    number(u.damage, 0, 1e7, 'damage')
    number(u.speed, 0, 4096, 'speed')
    number(u.range, 0, 4096, 'range')
    number(u.accuracy, 0, 100, 'accuracy')
    number(u.period, 1, 600, 'period', true)
    number(u.projectileSpeed, 0, 4096, 'projectileSpeed')
    valid(['nearest', 'weakest', 'strongest', 'random'].includes(u.ai), 'ai')
    array(u.skills, 8, 'unit.skills')
    valid(
      new Set(u.skills).size === u.skills.length && u.skills.every((id) => skills.has(id)),
      'skill reference'
    )
    if (c.kind === 'battle') {
      valid(
        u.x >= u.radius &&
          u.x <= c.width - u.radius &&
          u.y >= u.radius &&
          u.y <= c.height - u.radius,
        'unit bounds'
      )
      for (const w of c.walls)
        valid(
          u.x <= w.x - u.radius ||
            u.x >= w.x + w.width + u.radius ||
            u.y <= w.y - u.radius ||
            u.y >= w.y + w.height + u.radius,
          'spawn in wall'
        )
    }
  }
  for (const s of c.skills) {
    valid(s.id !== 'basic', 'reserved skill ID')
    valid(['start', 'tick', 'hit', 'hurt', 'kill', 'death'].includes(s.trigger), 'trigger')
    valid(['self', 'enemy', 'ally', 'source'].includes(s.target), 'target')
    valid(['damage', 'heal', 'buff'].includes(s.effect), 'effect')
    number(s.cooldown, 1, 600, 'cooldown', true)
    number(s.range, 0, 4096, 'range')
    number(s.chance, 0, 100, 'chance')
    number(s.amount, s.effect === 'buff' ? -1e6 : 0, 1e7, 'amount')
    number(s.projectileSpeed ?? 0, 0, 4096, 'projectileSpeed')
    if (s.effect === 'buff') {
      valid(
        s.buff &&
          ['damage', 'armor', 'speed', 'accuracy', 'stun', 'regen', 'burn'].includes(s.buff.stat),
        'buff'
      )
      number(s.buff.duration, 1, 600, 'duration', true)
      number(s.buff.stacks, 1, 16, 'stacks', true)
      if (s.buff.stat === 'burn' || s.buff.stat === 'regen') valid(s.amount >= 0, 'periodic amount')
    }
  }
  if (c.kind === 'battle') {
    valid(new Set(c.units.map((u) => u.team)).size >= 2, 'teams')
    return
  }
  for (const k of worldInputs(c.kind)) valid(Object.hasOwn(c.params, k), 'parameter ' + k)
  if (c.kind === 'race') {
    const r = c.race
    valid(r, 'race')
    number(r.length, 1, 1e7, 'track length')
    array(r.bends, 128, 'bends')
    let last = 0
    for (const b of r.bends) {
      number(b.at, last, r.length, 'bend')
      valid(b.at > last, 'bend order')
      last = b.at
      number(b.limit, 0, 4096, 'bend limit')
    }
  } else if (c.kind === 'rhythm') {
    const r = c.rhythm
    valid(r, 'rhythm')
    number(r.lanes, 1, 16, 'lanes', true)
    array(r.notes, 4096, 'notes', 1)
    for (const note of r.notes) {
      number(note.tick, 1, c.ticks, 'note tick', true)
      number(note.lane, 0, r.lanes - 1, 'note lane', true)
    }
  } else if (c.kind === 'economy') {
    const e = c.economy
    valid(e, 'economy')
    array(e.demand, 600, 'demand', 1)
    for (const n of e.demand) number(n, 0, 1e6, 'demand', true)
    if (e.grants !== undefined) {
      array(e.grants, 600, 'grants', 1)
      for (const n of e.grants) number(n, 0, 1e6, 'grant')
    }
    number(e.lead, 1, 600, 'lead', true)
    number(e.capacity, 1, 1e7, 'capacity', true)
    number(e.upkeep, 0, 1e8, 'upkeep')
  } else if (c.kind === 'story') {
    const s = c.story
    valid(s, 'story')
    array(s.nodes, 256, 'nodes', 1)
    const nodes = unique(s.nodes, 'node')
    valid(nodes.has(s.start), 'story start')
    for (const n of s.nodes) {
      number(n.result ?? 0, -1e6, 1e6, 'ending')
      array(n.choices, 32, 'choices')
      for (const o of n.choices) {
        valid(isKey(o.id) && nodes.has(o.to) && nodes.has(o.failure), 'story path')
        number(o.minTrust, 0, 100, 'threshold')
        number(o.cost, 0, 1e4, 'energy')
        number(o.difficulty, 0, 200, 'difficulty')
        number(o.trust, -100, 100, 'trust')
        number(o.reward, -1e6, 1e6, 'reward')
      }
    }
  } else {
    const cset = c.cards
    valid(cset && c.units.length === 2, 'card players')
    number(cset.handLimit, 1, 32, 'handLimit', true)
    array(cset.deck, 256, 'deck', 1)
    unique(cset.deck, 'card')
    for (const card of cset.deck) {
      number(card.cost, 0, 1e4, 'card cost')
      for (const k of ['power', 'heal', 'block'] as const) number(card[k], 0, 1e5, 'card ' + k)
    }
  }
  if (['rhythm', 'story', 'economy'].includes(c.kind)) valid(c.units.length === 1, 'solo player')
}
