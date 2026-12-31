import { blankBuild } from '../../build/kernel'
import type { BuildDocument } from '../../build/types'
import type { Genre } from '../../analysis/contract'
import type { Label, ModelEditor } from './models'

type Stat = [Label, number, number, string?]
const combat: Stat[] = [
  ['power', 25, 250],
  ['health', 140, 1000],
  ['speed', 3, 15],
  ['range', 24, 100],
  ['armor', 5, 100],
  ['accuracy', 85, 100, '%']
]
const cards: Stat[] = [
  ['power', 9, 80],
  ['health', 80, 500],
  ['energy', 3, 10],
  ['draw', 2, 10]
]

// Side markers generate symmetric formula pairs. Each pair reads exactly the same pre-step state.
const side = (s: string, seat: string) =>
  s.replaceAll('@', seat).replaceAll('#', seat === 'A' ? 'B' : 'A')
const pair = (key: string, s: string) => ({ [key + 'A']: side(s, 'A'), [key + 'B']: side(s, 'B') })

const modifiers: Partial<Record<Genre, string>> = {
  idle: '1+0.06*floor(iteration/2)',
  turn: 'if(iteration%3==0,1.65,1)',
  autochess: '1+0.09*min(4,chain@)',
  rogue: '1+0.12*level@',
  mmo: 'if(iteration%4==0,1.7,0.94)',
  action: 'if(chain@>=2,1.35,1)',
  tower: '1+0.035*iteration+range@/200',
  strategy: '0.7+0.3*hp@/max(1,health@)',
  moba: '1+0.07*min(5,chain@)+if(hp#<health#*0.35,0.3,0)',
  shooter: 'if(iteration%4==0,0,if(randint(1,100)<=20,1.8,1))',
  rts: '1+0.16*floor(iteration/3)',
  fighter: 'if(chain@>=3,1.65,0.95)'
}
function resolveBattle(c: ModelEditor) {
  const { local, formula, step, genre, r } = c
  const hand = r.genres.includes('card')
  if (hand) {
    c.input('draw', 2, 8, '', 1)
    c.input('energy', 3, 8, '', 1)
    formula('limit', 'floor(energy)')
  }
  for (const seat of ['A', 'B']) formula('reduction', side('armor@/(35+armor@)', seat), seat)
  for (const seat of ['A', 'B']) {
    formula(
      'chance',
      side('min(100,max(0,accuracy@+(speed@-speed#)*2+(range@-range#)*0.25))', seat),
      seat
    )
    formula('damage', side('power@*(1-reduction#)*(0.85+speed@/20)', seat), seat)
    local('hp', 'health' + seat, seat)
    local('chain', 0, seat)
    if (hand) {
      local('deck', 1, seat)
      local('play', 0, seat)
    }
    if (r.genres.includes('rogue')) local('level', 0, seat)
    local('hit', 0, seat)
    local('bonus', 1, seat)
    local('strike', 0, seat)
  }
  if (hand) {
    step('drawPhase', pair('deck', 'min(8,deck@+max(0,floor(draw)+randint(-1,1)))'))
    step('combo', pair('play', 'min(deck@,limit)'))
    step('resolve', pair('deck', 'deck@-play@'))
  }
  if (r.genres.includes('rogue'))
    step('bonusRound', pair('level', 'level@+randint(0,1)'), 'iteration%2==0')
  const chance =
    genre === 'shooter' ? 'if(iteration%4==0,0,randint(1,100)<=chance@)' : 'randint(1,100)<=chance@'
  step('hitRate', pair('hit', chance))
  const modifier = modifiers[genre] ?? '1'
  const extras = r.genres.filter((id) => id !== genre && !!modifiers[id]).slice(0, 2)
  const hybrid = extras.map((id) => '*(0.65+0.35*(' + modifiers[id] + '))').join('')
  step('opener', pair('bonus', '(' + modifier + ')' + hybrid + (hand ? '*(0.8+play@*0.1)' : '')))
  step('resolve', {
    ...pair('chain', 'if(hit@,chain@+1,0)'),
    ...pair('strike', 'round(hit@*damage@*bonus@*randint(90,110)/100)')
  })
  step('defend', pair('hp', 'max(0,hp@-strike#)'))
  if (genre === 'mmo' || genre === 'rts')
    step(
      'recovery',
      pair('hp', 'if(hp@>0,min(health@,hp@+round(health@*0.08)),0)'),
      'iteration%3==0'
    )
}
function resolveCards(c: ModelEditor) {
  const { local, formula, step, r } = c
  for (const seat of ['A', 'B']) {
    formula('damage', side('power@*(0.9+energy@/30)', seat), seat)
    formula('limit', side('max(0,floor(energy@))', seat), seat)
    local('hp', 'health' + seat, seat)
    local('deck', 1, seat)
    local('play', 0, seat)
    local('strike', 0, seat)
    if (r.genres.includes('rogue')) local('level', 0, seat)
  }
  step('drawPhase', pair('deck', 'min(8,deck@+max(0,floor(draw@)+randint(-1,1)))'))
  step('opener', pair('play', 'min(deck@,limit@)'))
  const perk = r.genres.includes('rogue')
  if (perk) step('bonusRound', pair('level', 'level@+randint(0,1)'), 'iteration%2==0')
  step('resolve', {
    ...pair('deck', 'deck@-play@'),
    ...pair(
      'strike',
      'round(damage@*play@*randint(80,120)/100' + (perk ? '*(1+0.1*level@)' : '') + ')'
    )
  })
  step('defend', pair('hp', 'max(0,hp@-strike#)'))
}

function lineup(c: ModelEditor, deck: boolean): BuildDocument {
  const { t, heading, notes, process, input } = c
  const b = blankBuild(heading + ' · ' + t.build)
  b.id = 'lineup_' + c.genre
  b.notes = notes
  b.bindings.process = process.id
  b.bindings.draw = 'hpA==hpB'
  for (const [id, value, max, unit] of deck ? cards : combat) {
    const min = id === 'health' ? 1 : 0
    b.attributes.push({ id, name: t[id], value, min, max, unit, evidence: 'assumed' })
    input(id, value, max, unit, min, id, 'A')
    input(id, value, max, unit, min, id, 'B')
    b.bindings.self[id + 'A'] = id
    b.bindings.other[id + 'B'] = id
    c.bindings[id === 'power' ? 'damage' : id] = (id === 'power' ? 'damage' : id) + 'A'
  }
  b.score = deck
    ? 'power*min(draw,energy)+health/4'
    : 'power*accuracy/100+health/10+armor+speed+range/10'
  b.slots = [{ id: 'parts', name: t.formation, min: 2, capacity: 3 }]
  b.budget = 6
  b.archetypes = []
  b.loadouts = []
  const variants: [Label, Label, number, Label, number][] = [
    ['burst', 'power', deck ? 1 : 3, deck ? 'energy' : 'range', deck ? 1 : 6],
    ['wall', 'health', deck ? 8 : 12, deck ? 'power' : 'armor', deck ? 1 : 4],
    ['tempo', deck ? 'draw' : 'accuracy', deck ? 1 : 6, deck ? 'health' : 'speed', deck ? 5 : 1]
  ]
  for (const [style, target, amount, alt, extra] of variants) {
    const tag = t[style]
    b.archetypes.push({ id: style, name: tag, tags: [tag], min: 2, match: 'any' })
    for (const core of [true, false]) {
      b.components.push({
        id: style + (core ? 'Core' : 'Support'),
        name: tag + ' · ' + (core ? t.core : t.support),
        slots: ['parts'],
        tags: [tag],
        cost: core ? 3 : 1,
        limit: 1,
        effects: [{ target: core ? target : alt, op: 'add', amount: core ? amount : extra }],
        evidence: 'assumed'
      })
    }
    b.synergies.push({
      id: style + 'Bond',
      name: tag + ' · ' + t.resonance,
      scope: 'selected',
      match: 'any',
      stack: 'highest',
      members: [],
      tags: [tag],
      tiers: [
        {
          count: 2,
          effects: [
            {
              target: target === 'draw' ? 'power' : target,
              op: 'percent',
              amount: target === 'accuracy' ? 5 : 10
            }
          ]
        }
      ],
      evidence: 'assumed'
    })
    b.loadouts.push({
      id: style + 'Set',
      name: tag + ' · ' + t.formation,
      picks: { parts: [style + 'Core', style + 'Support'] }
    })
  }
  b.active = b.loadouts[0]!.id
  return b
}

export function combatModels(c: ModelEditor) {
  const deck = c.genre === 'card'
  const build = lineup(c, deck)
  if (deck) resolveCards(c)
  else resolveBattle(c)
  const worldKind = c.finish(deck ? 'cards' : 'battle', [], 18, 'hpA>hpB', 'hpA<=0 || hpB<=0')
  return { build, worldKind }
}
