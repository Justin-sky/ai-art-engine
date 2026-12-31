import { createMxRng } from '../machinationsV2'
import type { Lang } from './contract'
import { worldLabel } from './worldConfig'
import type { WorldConfig, WorldEvent, WorldResult, WorldShot, WorldState } from './worldTypes'

export const clamp = (n: number, max = 100) => Math.min(max, Math.max(0, n))

export class WorldRuntime {
  readonly result: WorldResult
  readonly random: () => number
  readonly actors: WorldState[]
  readonly params: Record<string, number>
  tick = 0
  private work = 8_000_000
  constructor(
    readonly cfg: WorldConfig,
    seed: number,
    inputs: Record<string, number>,
    readonly lang: Lang,
    readonly opponent: Record<string, number> = {}
  ) {
    this.random = createMxRng(seed)
    this.params = { ...cfg.params, ...inputs }
    this.result = {
      seed,
      kind: cfg.kind,
      ticks: 0,
      metrics: {},
      events: [],
      frames: [],
      byUnit: {},
      bySource: {},
      eventCount: 0,
      truncated: false
    }
    this.actors = cfg.units.map((u) => ({
      id: u.id,
      x: u.x,
      y: u.y,
      hp: u.hp,
      maxHp: u.hp,
      score: 0,
      statuses: [],
      cooldowns: {},
      path: []
    }))
  }
  charge(n = 1) {
    this.work -= n
    if (this.work < 0)
      throw new Error('World work limit exceeded. Reduce ticks, obstacles, units or skills.')
  }
  event(
    type: string,
    actor: WorldState,
    detail: Partial<Omit<WorldEvent, 'type' | 'label' | 'tick' | 'actor'>> = {}
  ) {
    this.charge()
    const r = this.result
    r.eventCount++
    const count = (table: WorldResult['byUnit'], id: string) => {
      const row = (table[id] ??= {})
      row[type] = (row[type] ?? 0) + 1
      if (detail.amount != null) {
        const key = type + 'Amount'
        row[key] = (row[key] ?? 0) + detail.amount
      }
    }
    count(r.byUnit, actor.id)
    if (detail.source) count(r.bySource, detail.source)
    if (r.events.length >= 5000) {
      r.truncated = true
      return
    }
    r.events.push({
      tick: this.tick,
      type,
      actor: actor.id,
      label: worldLabel(type, this.lang),
      x: actor.x,
      y: actor.y,
      ...detail
    })
  }
  frame(shots: WorldShot[] = []) {
    // Include the retained replay in the budget, even when the visible event log is full.
    this.charge(shots.length * 4)
    for (const actor of this.actors) {
      this.charge(actor.path.length * 2 + actor.statuses.reduce((n, text) => n + text.length, 0))
    }
    this.result.ticks = this.tick
    this.result.frames.push({
      tick: this.tick,
      units: this.actors.map((a) => ({
        ...a,
        statuses: [...a.statuses],
        cooldowns: { ...a.cooldowns },
        path: a.path.map((p) => ({ x: p.x, y: p.y }))
      })),
      shots: shots.map(({ id, actor, x, y }) => ({ id, actor, x, y }))
    })
  }
}
