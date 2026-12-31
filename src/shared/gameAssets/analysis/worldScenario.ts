import { clamp, type WorldRuntime } from './worldRuntime'
import type { WorldCard } from './worldTypes'

function race(w: WorldRuntime) {
  const { cfg, actors, params: p } = w
  const track = cfg.race!
  const racers = actors.map((a, i) => {
    a.x = 0
    a.y = ((i + 0.5) * cfg.height) / actors.length
    return {
      a,
      distance: 0,
      v: 0,
      corner: 0,
      finish: 0,
      top: i ? cfg.units[i]!.speed : p.speed!,
      acceleration: i ? cfg.params.acceleration! : p.acceleration!,
      grip: i ? cfg.units[i]!.accuracy : p.handling!
    }
  })
  w.frame()
  while (w.tick < cfg.ticks) {
    w.tick++
    for (const racer of racers) {
      if (racer.finish) continue
      const { a, top, grip } = racer
      const initial = racer.distance
      racer.v = Math.min(top, racer.v + racer.acceleration)
      // Resolve each corner at its point of contact, even if crossed at high speed.
      let time = 1
      while (racer.corner < track.bends.length && racer.v > 0) {
        const bend = track.bends[racer.corner]!
        const crossing = (bend.at - racer.distance) / racer.v
        if (crossing > time) break
        time -= crossing
        racer.distance = bend.at
        const excess = Math.max(0, racer.v - bend.limit)
        const penalty = excess * (1 - grip / 100) * (0.5 + w.random() / 2)
        racer.v -= penalty
        racer.corner++
        w.event('turn', a, { amount: penalty, x: (bend.at / track.length) * cfg.width })
      }
      racer.distance = Math.min(track.length, racer.distance + racer.v * time)
      a.x = (racer.distance / track.length) * cfg.width
      a.score = racer.distance
      w.event('pace', a, { amount: racer.distance - initial })
      if (racer.distance >= track.length) {
        racer.finish = w.tick
        w.event('finish', a, { amount: w.tick })
      }
    }
    w.frame()
    if (racers.every((r) => r.finish)) break
  }
  const first = racers[0]!
  w.result.metrics = {
    distance: first.distance,
    finishTime: first.finish,
    score: first.distance + (first.finish ? cfg.ticks - first.finish : 0)
  }
}

function rhythm(w: WorldRuntime) {
  const { cfg, params: p } = w
  const a = w.actors[0]!,
    chart = cfg.rhythm!
  const notes = [...chart.notes].sort((a, b) => a.tick - b.tick)
  let hits = 0,
    streak = 0,
    best = 0,
    next = 0
  a.x = 0
  w.frame()
  while (w.tick < cfg.ticks) {
    w.tick++
    a.x = (w.tick * cfg.width) / cfg.ticks
    while (notes[next]?.tick === w.tick) {
      const note = notes[next++]!
      a.y = ((note.lane + 0.5) * cfg.height) / chart.lanes
      const offset = p.reaction! + (2 * w.random() - 1) * (100 - p.accuracy!) * 3
      const delta = Math.abs(offset)
      const hit = delta <= p.window!
      const perfect = delta <= p.window! * 0.35
      streak = hit ? streak + 1 : 0
      best = Math.max(best, streak)
      if (hit) {
        hits++
        a.score += (perfect ? 100 : 60) + Math.min(50, streak - 1)
      }
      w.event(perfect ? 'perfect' : hit ? 'hit' : 'miss', a, {
        source: 'lane' + note.lane,
        amount: offset
      })
    }
    w.frame()
  }
  w.result.metrics = {
    score: a.score,
    combo: best,
    hits,
    misses: notes.length - hits,
    accuracy: (hits * 100) / notes.length
  }
}

function economy(w: WorldRuntime) {
  const { cfg, params: p } = w
  const a = w.actors[0]!,
    e = cfg.economy!
  let cash = p.capital!,
    stock = 0,
    pending = 0,
    sold = 0
  const arrivals = new Map<number, number>()
  a.x = a.y = 0
  w.frame()
  while (w.tick < cfg.ticks) {
    w.tick++
    a.x = (w.tick * cfg.width) / cfg.ticks
    if (e.grants) {
      const grant = e.grants[(w.tick - 1) % e.grants.length]!
      cash += grant
      w.event('grant', a, { amount: grant })
    }
    const receive = arrivals.get(w.tick) ?? 0
    if (receive) {
      stock += receive
      pending -= receive
      w.event('supply', a, { amount: receive })
    }
    const demand = e.demand[(w.tick - 1) % e.demand.length]!
    const sale = Math.min(stock, demand)
    if (sale) {
      sold += sale
      stock -= sale
      cash += sale * p.price!
      w.event('sale', a, { amount: sale })
    }
    cash -= e.upkeep
    if (e.upkeep) w.event('upkeep', a, { amount: e.upkeep })
    const affordable = p.cost! > 0 ? Math.max(0, cash / p.cost!) : p.production!
    const quantity = Math.floor(Math.min(affordable, p.production!, e.capacity - pending - stock))
    if (quantity > 0 && w.tick + e.lead <= cfg.ticks) {
      cash -= quantity * p.cost!
      pending += quantity
      arrivals.set(w.tick + e.lead, quantity)
      w.event('produce', a, { amount: quantity })
    }
    a.score = cash - p.capital!
    a.y = (stock * cfg.height) / e.capacity
    w.frame()
  }
  w.result.metrics = { score: a.score, profit: a.score, cash, sold }
}

function story(w: WorldRuntime) {
  const { cfg, params: p } = w
  const a = w.actors[0]!,
    story = cfg.story!
  const byId = new Map(story.nodes.map((n, i) => [n.id, { n, i }]))
  let node = byId.get(story.start)!,
    trust = p.trust!,
    energy = p.energy!,
    choices = 0,
    completed = 0
  const capture = () => {
    a.x = ((node.i + 0.5) * cfg.width) / story.nodes.length
    a.y = (trust / 100) * cfg.height
    a.hp = energy
    a.maxHp = Math.max(p.energy!, 1)
    a.statuses = [node.n.name]
    if (!node.n.choices.length) {
      const result = node.n.result ?? 0
      completed = Number(result > 0)
      a.score += result
      w.event('ending', a, { source: node.n.id, amount: result })
    }
    w.frame()
  }
  capture()
  while (node.n.choices.length && w.tick < cfg.ticks) {
    w.tick++
    const options = node.n.choices.filter((c) => c.minTrust <= trust && c.cost <= energy)
    const utility = (c: (typeof options)[number]) =>
      (clamp(100 + p.skill! - c.difficulty) * (c.reward + c.trust)) / 100 - c.cost
    options.sort((x, y) => utility(y) - utility(x))
    const option = options[0]
    if (!option) {
      w.event('blocked', a, { source: node.n.id })
      w.frame()
      break
    }
    const passed = p.skill! + Math.floor(w.random() * 100) >= option.difficulty
    energy -= option.cost
    choices++
    if (passed) {
      trust = clamp(trust + option.trust)
      a.score += option.reward
    }
    w.event(passed ? 'choice' : 'failure', a, {
      source: option.id,
      amount: passed ? option.reward : 0
    })
    node = byId.get(passed ? option.to : option.failure)!
    capture()
  }
  w.result.metrics = { score: a.score, trust, energy, choices, completed }
}

function cards(w: WorldRuntime) {
  const { cfg, params: p } = w
  const rules = cfg.cards!
  const players = w.actors.map((a, i) => {
    const seat = i ? w.opponent : p
    a.hp = a.maxHp = seat.health ?? cfg.units[i]!.hp
    return {
      a,
      block: 0,
      hand: [] as WorldCard[],
      deck: [] as WorldCard[],
      discard: [...rules.deck],
      damage: seat.damage ?? cfg.units[i]!.damage,
      budget: seat.energy ?? cfg.params.energy!,
      draws: Math.floor(seat.draw ?? cfg.params.draw!)
    }
  })
  w.frame()
  while (w.tick < cfg.ticks && players.every((player) => player.a.hp > 0)) {
    w.tick++
    const index = (w.tick - 1) % 2
    const player = players[index]!,
      other = players[1 - index]!
    const { a, hand, deck, discard } = player
    a.target = other.a.id
    player.block = 0
    for (let n = 0; n < player.draws && hand.length < rules.handLimit; n++) {
      if (!deck.length) {
        if (!discard.length) break
        deck.push(...discard.splice(0))
        for (let j = deck.length - 1; j > 0; j--) {
          const k = Math.floor(w.random() * (j + 1))
          const swap = deck[j]!
          deck[j] = deck[k]!
          deck[k] = swap
        }
        w.event('shuffle', a)
      }
      const card = deck.pop()!
      hand.push(card)
      w.event('drawCard', a, { source: card.id })
    }
    let energy = player.budget,
      played = 0
    const utility = (card: WorldCard) =>
      ((player.damage * card.power) / 100 +
        Math.min(a.maxHp - a.hp, card.heal) +
        card.block * 0.65) /
      Math.max(1, card.cost)
    while (hand.length && other.a.hp > 0) {
      const card = hand.filter((c) => c.cost <= energy).sort((x, y) => utility(y) - utility(x))[0]
      if (!card) break
      hand.splice(hand.indexOf(card), 1)
      discard.push(card)
      played++
      energy -= card.cost
      const source = card.id
      w.event('play', a, { source, amount: card.cost })
      if (card.block) {
        player.block += card.block
        w.event('shield', a, { source, amount: card.block })
      }
      const gain = Math.min(a.maxHp - a.hp, card.heal)
      if (gain) {
        a.hp += gain
        w.event('heal', a, { source, amount: gain })
      }
      const raw = (player.damage * card.power) / 100
      const absorbed = Math.min(raw, other.block)
      other.block -= absorbed
      const amount = Math.min(other.a.hp, raw - absorbed)
      if (amount) {
        other.a.hp -= amount
        a.score += amount
        w.event('hit', a, { source, target: other.a.id, amount })
        if (!other.a.hp) w.event('death', a, { source, target: other.a.id })
      }
    }
    if (!played) w.event('skip', a)
    for (const person of players) person.a.statuses = person.hand.map((c) => c.name)
    w.frame()
  }
  const first = players[0]!
  w.result.metrics = {
    score: first.a.score,
    damage: first.a.score,
    health: first.a.hp,
    played: w.result.byUnit[first.a.id]?.play ?? 0,
    hand: first.hand.length
  }
}
export function runScenario(w: WorldRuntime) {
  switch (w.cfg.kind) {
    case 'race':
      return race(w)
    case 'rhythm':
      return rhythm(w)
    case 'economy':
      return economy(w)
    case 'story':
      return story(w)
    case 'cards':
      return cards(w)
  }
}
