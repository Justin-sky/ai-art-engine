import { transfer } from './ledger'
import type { EconomyRuntime } from './runtime'

/** A buyer pays the seller. Only the fee is removed from circulation. */
export function installMarket(env: EconomyRuntime, id: string) {
  const { actors, ledger } = env
  if (actors.length < 2) throw new Error('Market requires at least two participants')
  const trade = () => {
    const buyer = actors[env.tick % actors.length]!
    const p = buyer.params
    const seller = actors[(env.tick + 1) % actors.length]!
    const total = Math.round(p.volume * p.unitPrice * 100) / 100
    const fee = Math.round(total * p.taxPct) / 100
    const ok = ledger.commit(env.ctx(buyer, id + '_trade', 'market.trade'), [
      ...transfer('gold', total - fee, buyer.id, seller.id),
      { owner: buyer.id, resource: 'gold', delta: -fee },
      ...transfer('goods', p.volume, seller.id, buyer.id)
    ])
    if (ok === 'accepted') {
      env.inc('trades')
      env.inc('turnover', total)
      env.inc('fee', fee)
    }
    if (env.tick + 1 < env.plan.settings.ticks) env.schedule(env.tick + 1, id + '_trade', trade)
  }
  env.schedule(0, id + '_trade', trade)
}

/** Shared finite bag, not N simulations of a private copy. Order rotates each round. */
export function installDraft(env: EconomyRuntime, id: string) {
  const { actors, params: p, ledger } = env
  const active = new Set(actors)
  const draw = () => {
    for (let index = 0; index < actors.length; index++) {
      const actor = actors[(index + env.tick) % actors.length]!
      if (!active.has(actor)) continue
      const ok = ledger.commit(env.ctx(actor, id + '_draw', 'draft.pick'), [
        { owner: 'world', resource: 'stock', delta: -1 },
        { owner: actor.id, resource: 'gold', delta: -actor.params.cost },
        { owner: actor.id, resource: 'held', delta: 1 }
      ])
      if (ok === 'accepted') env.inc('picks')
      else env.inc('misses')
    }
    if (
      (env.tick + 1) % p.eliminateEvery === 0 &&
      active.size > 1 &&
      env.active.has(id + '_return')
    ) {
      const index = Math.floor(env.random('world', id) * active.size)
      const eliminated = Array.from(active)[index]!
      const count = ledger.balance(eliminated.id, 'held')
      if (
        ledger.commit(env.ctx(eliminated, id + '_return', 'draft.return'), [
          { owner: eliminated.id, resource: 'held', delta: -count },
          { owner: 'world', resource: 'stock', delta: count }
        ]) === 'accepted'
      ) {
        active.delete(eliminated)
        env.inc('returns', count)
      }
    }
    env.metrics.inPool = ledger.balance('world', 'stock')
    env.metrics.inHands = actors.reduce((n, a) => n + ledger.balance(a.id, 'held'), 0)
    if (env.tick + 1 < env.plan.settings.ticks) env.schedule(env.tick + 1, id + '_draw', draw)
  }
  env.schedule(0, id + '_draw', draw)
}
