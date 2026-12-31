import type { ModelEditor } from './models'
import type { WorldKind } from '../../analysis/contract'

function production(c: ModelEditor) {
  const { input, local, formula, step, finish, genre } = c
  const keys = ['capital', 'price', 'production', 'cost']
  const gather = genre === 'sandbox' || genre === 'survival'
  input(
    'capital',
    gather ? 15 : 150,
    2000,
    '',
    0,
    gather ? 'raw' : genre === 'general' ? 'budget' : 'capital'
  )
  input('price', gather ? 2 : 15, 100, '', 0, gather ? 'baseSkill' : 'price')
  input('production', 6, 50, '', 1, gather ? 'crop' : 'production')
  input(
    'cost',
    7,
    100,
    '',
    1,
    gather ? (genre === 'survival' ? 'consumption' : 'craftCost') : 'cost'
  )
  if (gather) {
    formula('limit', 'production*(1+price/100)')
    formula('margin', 'limit-cost')
    local('reserve', 'capital')
    local('quantity')
    step('gather', { quantity: 'max(0,floor(limit+randint(-3,3)))' })
    if (genre === 'survival') {
      local('days')
      step('upkeep', {
        reserve: 'max(0,reserve+quantity-cost)',
        days: 'days+if(reserve+quantity>=cost,1,0)'
      })
      return finish('economy', keys, 12, 'days>=12', 'days<iteration')
    }
    const survival = c.r.genres.includes('survival')
    input('goal', survival ? 10 : 12, 100, '', 1, 'goalOutput')
    local('structures')
    if (survival) {
      input('consumption', 1, 10)
      step('upkeep', { quantity: 'quantity-consumption' })
    }
    step('craft', {
      structures: 'structures+floor(max(0,reserve+quantity)/cost)',
      reserve: 'max(0,reserve+quantity)%cost'
    })
    return finish('economy', keys, 12, 'structures>=goal', 'structures>=goal')
  }
  formula('margin', 'price-cost')
  formula('gain', 'margin*production')
  if (genre === 'idle') {
    input('goal', 760, 5000, '', 1, 'goalOutput')
    formula('reinvest', 'production*cost*3')
    local('income')
    local('balance', 'capital')
    local('level', 1)
    local('quantity')
    step('gain', { quantity: 'round(gain*(1+0.18*(level-1))*randint(90,110)/100)' })
    step('update', { income: 'income+quantity', balance: 'balance+quantity' })
    step('invest', { balance: 'balance-reinvest', level: 'level+1' }, 'balance>=reinvest')
    return finish('economy', keys, 10, 'income>=goal', 'income>=goal || balance<0')
  }
  if (genre === 'general') {
    input('goal', 570, 5000, '', 1, 'objective')
    local('progress', 'capital')
    local('impact')
    step('move', { impact: 'round(gain*randint(60,140)/100)' })
    step('update', { progress: 'progress+impact' })
    return finish('economy', keys, 9, 'progress>=goal', 'progress>=goal || progress<=0')
  }
  input('goal', 600, 5000, '', 1, 'targetCash')
  local('balance', 'capital')
  local('stock')
  local('quantity')
  local('demand')
  local('fulfilled')
  step('supply', {
    quantity: 'min(floor(balance/cost),floor(production))',
    demand: 'randint(2,10)'
  })
  step('deliver', { fulfilled: 'min(demand,stock+quantity)' })
  step('update', {
    stock: 'stock+quantity-fulfilled',
    balance: 'balance+fulfilled*price-quantity*cost'
  })
  return finish('economy', keys, 12, 'balance>=goal', 'balance>=goal || (balance<cost && stock==0)')
}

function race(c: ModelEditor) {
  const { input, formula, local, step, finish, genre } = c
  const keys = ['speed', 'acceleration', 'handling']
  input('speed', 12, 50, '', 1)
  input('acceleration', 2, 10, '', 0.1)
  input('handling', 80, 100, '%')
  if (genre === 'sports') {
    formula('possession', 'min(90,25+speed+acceleration*5)')
    formula('precision', 'min(90,handling*0.55)')
    local('home')
    local('away')
    local('fatigue')
    local('roll')
    step('possession', { roll: 'randint(1,100)<=possession-fatigue' })
    step('shot', {
      home: 'home+if(roll && randint(1,100)<=precision,1,0)',
      away: 'away+if(!roll && randint(1,100)<=38,1,0)'
    })
    step('fatigue', { fatigue: 'min(15,fatigue+0.4)' })
    return finish('race', keys, 16, 'home>away')
  }
  input('length', 172, 3000, 'm', 1)
  formula('corner', '1-handling/100')
  formula('time', 'length/speed')
  local('position')
  local('velocity')
  step('accelerate', { velocity: 'min(speed,velocity+acceleration)' })
  step('corner', { velocity: 'max(0,velocity*(1-corner*randint(50,150)/100))' }, 'iteration%4==0')
  step('travel', { position: 'position+max(0,velocity)' })
  return finish('race', keys, 18, 'position>=length', 'position>=length')
}

export function activityModels(c: ModelEditor): WorldKind | undefined {
  const { genre, formula, input, local, step, finish } = c
  if (genre === 'racing' || genre === 'sports') return race(c)
  if (genre === 'rhythm') {
    input('accuracy', 85, 100, '%')
    input('reaction', 35, 400, 'ms')
    input('window', 100, 400, 'ms', 1)
    input('goal', 2100, 5000, '', 1, 'successThreshold')
    formula('risk', '100-accuracy')
    formula('precision', 'max(0,window-reaction)', '', 'timingSlack')
    local('score')
    local('error')
    local('chain')
    step('judge', { error: 'abs(reaction+randint(-80,80))+if(randint(1,100)<=risk,window,0)' })
    step('chain', { chain: 'if(error<=window,chain+1,0)' })
    step('update', { score: 'score+if(chain>0,100+5*min(chain,10),0)' })
    return finish('rhythm', ['accuracy', 'reaction', 'window'], 24, 'score>=goal')
  }
  if (genre === 'story' || genre === 'puzzle') {
    const puzzle = genre === 'puzzle'
    input('trust', puzzle ? 3 : 25, 100, '', 0, puzzle ? 'tiles' : 'trust')
    input('energy', 10, 32, '', 1, puzzle ? 'moves' : 'energy')
    input('skill', 65, 100, '%')
    input('goal', puzzle ? 33 : 65, 200, '', 1, puzzle ? 'goalOutput' : 'ending')
    formula('capacity', 'floor(energy)')
    formula('precision', 'skill/100', '', 'baseChance')
    local('progress', 'trust', '', puzzle ? 'clear' : 'relationship')
    local('roll')
    local('impact')
    if (puzzle) {
      step('cascade', { roll: 'if(randint(1,100)<=precision*100,randint(1,3),0)' })
      step('move', { impact: 'if(roll>0,2+roll,1)' })
    } else {
      step('choice', { roll: 'randint(1,100)<=100*precision+min(10,progress/10)' })
      step('move', { impact: 'if(roll,8,-4)' })
    }
    step('update', { progress: 'max(0,progress+impact)' })
    return finish(
      'story',
      ['trust', 'energy', 'skill'],
      32,
      'progress>=goal',
      'progress>=goal || iteration>=capacity'
    )
  }
  if (genre === 'idle' && c.r.genres.includes('turn')) return undefined
  if (['idle', 'management', 'sandbox', 'survival', 'general'].includes(genre)) return production(c)
  return undefined
}
