import {
  getMxSimulationDoc,
  runMxSimulation,
  type MxDocument,
  type MxRunResult
} from '../machinationsV2'
import { port } from './plan'
import { economyTemplate, type Locale } from './templates'
import type { Driver, EconomyPlan } from './model'
import type { EconomyRuntime } from './runtime'

/** Bind inventory pools explicitly. A color alone is not proof that two counters
 * measure the same thing. Ignore registers, control edges and note text. */
export function nativePlan(doc: MxDocument, locale: Locale = 'zh'): EconomyPlan {
  const plan = economyTemplate('empty', locale)
  plan.id = 'native'
  plan.title = doc.title?.trim() || 'Machinations'
  plan.resources = []
  plan.modules = [{ id: 'root', name: doc.title || 'Machinations', ports: [] }]
  plan.rules = []
  const pools: Record<string, string> = {}
  const graph = getMxSimulationDoc(doc)
  const groups = graph.groups ?? []
  const layerMap = new Map<string, string>()
  for (const n of graph.nodes) {
    if (n.kind !== 'pool') continue
    const index = groups.findIndex(
      (g) => g.x <= n.x && n.x <= g.x + g.width && g.y <= n.y && n.y <= g.y + g.height
    )
    const layer = graph.layers.find((l) => l.id === n.layerId)
    const group = index >= 0 ? groups[index] : undefined
    const key = group ? 'group_' + index : 'layer_' + (layer?.id ?? 'base')
    const module = layerMap.get(key) ?? 'system_' + layerMap.size
    if (!layerMap.has(key)) {
      plan.modules.push({
        id: module,
        name: group?.label || layer?.name || doc.title || module,
        parent: 'root',
        ports: [],
        nodes: []
      })
      layerMap.set(key, module)
    }
    const m = plan.modules.find((x) => x.id === module)!
    const res = graph.resources.find((r) => r.id === n.resourceId)
    const id = 'pool_' + plan.resources.length
    pools[n.id] = id
    m.nodes!.push(n.id)
    m.ports.push(port('in', id), port('out', id))
    const initial = Math.min(
      n.capacity && n.capacity > 0 ? n.capacity : Infinity,
      Math.max(0, n.initial ?? 0)
    )
    plan.resources.push({
      id,
      name: n.label || n.id,
      kind: 'material',
      unit: res?.name || 'unit',
      scope: 'player',
      initial: Number(initial.toFixed(6)),
      precision: 6,
      evidence: 'configured',
      color: res?.color
    })
  }
  plan.settings = {
    ticks: doc.settings.steps,
    ticksPerDay: doc.settings.steps,
    daysPerPeriod: 1,
    seed: doc.settings.seed,
    runs: doc.settings.runs,
    players: 1
  }
  plan.drivers = [{ kind: 'mx', module: 'root', pools }]
  return plan
}

/** Import changes, not absolute snapshot balances, into the same ledger as the
 * enclosing plan. Mirror gross native pool in/out (even when net movement is 0).
 * Unexplained deltas stay visible as reconciliation entries. */
export function installNative(
  env: EconomyRuntime,
  driver: Extract<Driver, { kind: 'mx' }>,
  doc: MxDocument,
  existing?: MxRunResult
) {
  const simDoc = getMxSimulationDoc(doc)
  const moduleByPool = new Map<string, string>()
  for (const m of env.plan.modules) for (const node of m.nodes ?? []) moduleByPool.set(node, m.id)
  const links = new Map<string, { id: string; sign: number }[]>()
  for (const e of simDoc.edges) {
    if (e.kind !== 'resource' || e.targetEdgeId) continue
    for (const [pool, sign] of [
      [e.from, -1],
      [e.to, 1]
    ] as const) {
      if (!Object.hasOwn(driver.pools, pool)) continue
      const list = links.get(pool) ?? []
      list.push({ id: e.id, sign })
      links.set(pool, list)
    }
  }
  for (const a of env.actors) {
    const run =
      existing ??
      runMxSimulation(doc, {
        steps: env.plan.settings.ticks,
        seed: env.seed + (a.id - 1) * 7919,
        skipTokenHistory: true
      })
    for (const [node, resource] of Object.entries(driver.pools)) {
      const module = moduleByPool.get(node) ?? driver.module
      if (!env.active.has(module)) continue
      if (!Object.hasOwn(run.snapshots[0]!, node)) throw new Error('Missing native pool: ' + node)
      const toQuantity = (n: number) =>
        Number(n.toFixed(env.ledger.definition(resource).precision ?? 0))
      // A designer may change the pool after mapping. Capture that difference
      // once, before ordinary transactions, without counting it as a reward.
      const liveOpening = toQuantity(run.snapshots[0]![node]!)
      if (liveOpening !== env.ledger.balance(a.id, resource)) {
        env.schedule(0, module, () => {
          const status = env.ledger.snapshot(env.ctx(a, module, 'mx.' + node + '.opening'), {
            [resource]: liveOpening
          })
          if (status !== 'accepted') throw new Error('Invalid native opening: ' + node)
        })
      }
      const book = (step: number) => {
        let incoming = 0,
          outgoing = 0
        for (const e of links.get(node) ?? []) {
          const amount = run.edgeFlows[step]?.[e.id] ?? 0
          if (e.sign === 1) incoming += amount
          else outgoing += amount
        }
        incoming = toQuantity(incoming)
        outgoing = toQuantity(outgoing)
        const delta =
          toQuantity(run.snapshots[step]![node]!) - toQuantity(run.snapshots[step - 1]![node]!)
        const adjust = toQuantity(delta - (incoming - outgoing))
        const ctx = (op: string) => env.ctx(a, module, 'mx.' + node + '.' + op)
        const write = (name: string, n: number, adjustment = false) => {
          if (!n) return
          const status = env.ledger.commit(ctx(name), [
            {
              owner: a.id,
              resource,
              delta: toQuantity(n),
              ...(adjustment ? { kind: 'reconcile' as const } : {})
            }
          ])
          if (status !== 'accepted') throw new Error('Native pool cannot reconcile: ' + node)
        }
        write('in', incoming)
        if (adjust > 0) write('sync', adjust, true)
        write('out', -outgoing)
        if (adjust < 0) write('sync', adjust, true)
      }
      for (let k = 1; k <= run.stepsRun; k++) env.schedule(k - 1, module, () => book(k))
    }
  }
}
