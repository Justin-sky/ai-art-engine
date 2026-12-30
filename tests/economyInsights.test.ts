import { describe, it, expect } from 'vitest'
import {
  labelIndex,
  wireDirection
} from '../src/renderer/src/components/dive/machinations/economy/signalLabels'
import {
  moduleSources,
  sourceRules,
  linkedRows,
  displayCell
} from '../src/renderer/src/components/dive/machinations/economy/moduleSources'
import {
  cardHeight,
  routeLink
} from '../src/renderer/src/components/dive/machinations/economy/mapLayout'
import { moduleIndex } from '../src/renderer/src/components/dive/machinations/economy/moduleIndex'
import { blankEconomy } from '../src/shared/gameAssets/economy/templates'
import { explainTransaction, simulateEconomy } from '../src/shared/gameAssets/economy/experiment'
import {
  amounts,
  embeddedCatalog,
  parseCatalog,
  searchCatalog,
  importAction,
  importParameter,
  numericExtract,
  reference,
  type DataCatalog
} from '../src/shared/gameAssets/economy/catalog'
import { parseEconomyModel } from '../src/shared/gameAssets/economy/node'
import { compareBalance } from '../src/shared/gameAssets/simulation/balance'
import { blankNumerical, NumericalKernel } from '../src/shared/gameAssets/simulation/numeric'
import { numericalDependencies } from '../src/shared/gameAssets/simulation/probe'
import { economyOperation } from '../src/shared/gameAssets/economy/operations'
function setup() {
  const p = blankEconomy()
  p.settings = { ticks: 4, players: 1, ticksPerDay: 2, daysPerPeriod: 2, runs: 3, seed: 807 }
  p.resources.push({
    id: 'cash',
    name: 'Cash',
    unit: 'coin',
    scope: 'player',
    kind: 'currency',
    initial: 0,
    evidence: 'configured',
    externalId: '2'
  })
  p.states = [{ id: 'level', name: 'Level', scope: 'player', kind: 'counter', initial: 1 }]
  p.params = [{ key: 'rate', name: 'Rate', value: 2, evidence: 'configured', min: 0, max: 8 }]
  p.rules = [
    {
      id: 'pay',
      module: 'root',
      name: 'Pay',
      at: 0,
      every: 1,
      when: 'level>=1',
      postings: [{ resource: 'cash', amount: 'rate' }],
      effects: [{ state: 'level', op: 'add', value: 1 }]
    }
  ]
  return p
}
const book: DataCatalog = {
  schema: 'catalog@1',
  id: 'data',
  revision: '1',
  title: 'Sources',
  resources: { table: 'items', key: 'id', name: 'name' },
  tables: [
    {
      id: 'items',
      group: 'a',
      title: 'Items',
      columns: ['id', 'name'],
      rows: [
        ['1', 'A'],
        ['2', 'B']
      ]
    },
    {
      id: 'trade',
      group: 'b',
      title: 'Trade',
      columns: ['id', 'cost', 'grant', 'x', 'y'],
      roles: { id: 'key', cost: 'cost', grant: 'grant' },
      rows: [
        ['T', '1=2', '2=3', 1, '2.5'],
        ['Z', '2=3', '1=1', 4, 7]
      ]
    }
  ]
}
describe('source projections', () => {
  it('deduplicates field-level rule links and keeps table-wide rules out of the row list', () => {
    const rule = { kind: 'rule' as const, table: 'trade', field: 'cost', target: 'pay', row: 'T' }
    const links = [
      rule,
      { ...rule, field: 'grant' },
      { ...rule, row: 'Z', target: 'sell' },
      { ...rule, table: 'other', target: 'read' },
      { ...rule, row: undefined, target: 'all' }
    ]
    const matches = sourceRules(links, [{ id: 'trade' }])
    expect([...matches.all]).toEqual(['pay', 'sell', 'all'])
    expect([...matches.rows.get('T')!]).toEqual(['pay'])
    expect([...sourceRules(links, [{ id: 'trade', keys: new Set(['Z']) }]).all]).toEqual(['sell'])
    expect(sourceRules(links, []).all.size).toBe(0)
  })
  it('shows all rows of an index even when the module itself runs no rules', () => {
    const t = book.tables[1]!
    const link = { kind: 'module' as const, target: 'index', table: t.id, field: 'id' }
    const all = moduleSources([{ ...link, row: 'Z' }, link, { ...link, row: 'T' }], 'index')
    expect(all).toEqual([{ id: 'trade' }])
    expect(linkedRows(t, all[0]!.keys)).toEqual([0, 1])
    const names = new Map([
      ['1', 'Ore'],
      ['2', 'Plate']
    ])
    expect(displayCell(t, 0, 1, names)).toBe('Ore × 2')
    expect(displayCell(t, 0, 2, names)).toBe('Plate × 3')
    expect(displayCell(t, 0, 4, names)).toBe('2.5')
  })
  it('shows only the linked source rows, regardless of how many fields are referenced', () => {
    const t = book.tables[1]!
    const link = { kind: 'module' as const, target: 'index', table: t.id, field: 'cost', row: 'Z' }
    const sources = moduleSources(
      [
        link,
        { ...link, field: 'grant' },
        { ...link, kind: 'rule', row: 'T' },
        { ...link, target: 'other', row: 'T' }
      ],
      'index'
    )
    expect(sources).toHaveLength(1)
    expect(linkedRows(t, sources[0]!.keys)).toEqual([1])
    expect(linkedRows(t, new Set(['missing']))).toEqual([])
    expect(moduleSources([link], 'other')).toEqual([])
  })
  it('retains mixed data, binds by external id and only embeds provenance', () => {
    const p = setup(),
      c = parseCatalog(JSON.stringify(book)),
      t = c.tables[1]!
    expect(searchCatalog(t, '2=3', 'cost')).toEqual([1])
    expect(amounts('123=2|7=0.29')).toEqual([
      { id: '123', quantity: 2 },
      { id: '7', quantity: 0.29 }
    ])
    for (const v of ['1=3|', '0', '1=2;3=4', '1=4|2=?', '1=2#0.35']) expect(amounts(v)).toEqual([])
    const k = importParameter(p, c, t, 0, 'y', 'Value')
    expect(p.params.find((a) => a.key === k)?.value).toBe(2.5)
    const id = importAction(p, c, t, {
      name: 'get',
      at: 0,
      row: 0,
      module: 'root',
      grants: 'grant'
    })
    expect(p.rules.find((v) => v.id === id)?.postings).toEqual([{ resource: 'cash', amount: 3 }])
    importAction(p, c, t, {
      name: 'trade',
      at: 1,
      row: 1,
      module: 'root',
      grants: 'grant',
      costs: 'cost'
    })
    expect(p.resources).toHaveLength(2)
    expect(p.resources[1]?.name).toBe('A')
    const out = simulateEconomy(p)
    expect(out.actors[0]?.inventory).toMatchObject({ cash: 8, item_1: 1 })
    expect(p.catalog?.links[0]?.row).toBe('T')
    expect(JSON.stringify(p.catalog)).not.toContain('1=2')
    expect(parseEconomyModel({ schema: 'economy-project@1', plan: p, catalog: c })).toEqual(p)
    expect(() => parseEconomyModel({ schema: 'mx@2', economy: p })).toThrow()
  })
  it('does not silently coerce missing, malformed or ambiguous table cells', () => {
    const t = book.tables[1]!
    expect(numericExtract(book, t, ['x', 'y'], [0, 1]).tables[0]?.rows).toEqual([
      { x: 1, y: 2.5 },
      { x: 4, y: 7 }
    ])
    expect(() => numericExtract(book, t, ['id'], [0])).toThrow(/trade/)
    expect(() => parseCatalog({ ...book, tables: [{ ...t, rows: [['x']] }] })).toThrow()
    expect(() =>
      importAction(setup(), book, t, { at: 0, row: 0, name: 'bad', module: 'root', costs: 'x' })
    ).toThrow()
    const p = setup()
    p.catalog = reference({ ...book, revision: '2' })
    expect(() => importParameter(p, book, t, 0, 'y', 'value')).toThrow()
  })
})
describe('paired balance and explainable replay', () => {
  it('traces a state-only transaction and follows the originating event', () => {
    const p = setup()
    p.rules[0]!.emit = 'onLevel'
    p.rules.push({
      id: 'echo',
      name: 'echo',
      module: 'root',
      at: 0,
      on: 'onLevel',
      postings: [],
      effects: [{ state: 'level', op: 'add', value: 10 }]
    })
    const s = simulateEconomy(p)
    const event = s.events.find((e) => e.action === 'echo')
    expect(event).toMatchObject({ transaction: '2', parentTransaction: '1' })
    const x = explainTransaction(p, event!.transaction!)
    expect(x.entries).toEqual([])
    expect(x.frame?.states).toEqual([{ key: 'level', before: 2, after: 12 }])
    expect(x.frame?.parent).toBe('1')
  })
  it('resolves both interpolation points through foreign keys, excludes unrelated inputs and clamps exactly', () => {
    const p = setup(),
      d = blankNumerical()
    p.catalog = {
      ...reference(book),
      links: [
        {
          kind: 'curve',
          target: 'levels',
          table: 'trade',
          field: 'y',
          projection: { key: 'foreignId', columns: ['reward'] }
        }
      ]
    }
    d.inputs = [
      { id: 'indexValue', name: 'index', value: 1 },
      { id: 'unused', name: 'unused', value: 1 }
    ]
    d.tables = [
      {
        id: 'levels',
        name: 'Levels',
        columns: ['key', 'foreignId', 'reward'].map((id) => ({ id, name: id })),
        rows: [
          { key: 1, foreignId: 30, reward: 10 },
          { key: 3, foreignId: 42, reward: 20 }
        ]
      }
    ]
    d.formulas = [
      {
        id: 'result',
        name: 'Result',
        formula: 'indexValue',
        curve: { table: 'levels', x: 'key', y: 'reward', mode: 'linear' }
      }
    ]
    p.simulation = {
      schema: 'simulation@1',
      snapshot: { numerical: d },
      inputs: { indexValue: 'rate', unused: 'tick' },
      outputs: { award: 'result' }
    }
    p.rules[0]!.postings[0]!.amount = 'award'
    const x = explainTransaction(p, '1').frame!
    expect(x.reads).not.toHaveProperty('tick')
    expect(x.lookups?.[0]).toMatchObject({
      key: 2,
      result: 15,
      sources: [
        { table: 'trade', field: 'y', row: '30' },
        { table: 'trade', field: 'y', row: '42' }
      ]
    })
    const curve = d.formulas[0]!.curve!
    curve.mode = 'step'
    expect(explainTransaction(p, '1').frame?.lookups?.[0]).toMatchObject({
      result: 10,
      sources: [{ row: '30' }]
    })
    curve.mode = 'linear'
    for (const [key, row] of [
      [0, 30],
      [1, 30],
      [3, 42],
      [6, 42]
    ] as const) {
      p.params[0]!.value = key
      expect(explainTransaction(p, '1').frame?.lookups?.[0]?.sources.map((v) => v.row)).toEqual([
        String(row)
      ])
    }
  })
  it('compares matching seeds and keeps never-reached targets out of first passage', () => {
    const p = setup(),
      copy = JSON.stringify(p)
    const spec = { params: { rate: 3 }, resource: 'cash', owner: 1, target: 10 }
    const result = compareBalance(p, spec)
    expect(result.reached).toMatchObject({ a: 0, b: 3, onlyB: 3, both: 0, neither: 0 })
    expect(result.reached.firstA).toBeUndefined()
    expect(result.reached.firstB?.p50).toBe(4)
    expect(result.closing).toMatchObject({
      increased: 3,
      a: { mean: 8 },
      b: { mean: 12 },
      difference: { mean: 4 }
    })
    expect(result.timeline.map((x) => x.a.p50)).toEqual([0, 2, 4, 6, 8])
    expect(result.issued[0]?.difference.mean).toBe(4)
    expect(result.consumed[0]?.difference.mean).toBe(0)
    expect(result.expired[0]?.difference.mean).toBe(0)
    expect(compareBalance(p, { ...spec, target: 6 }).reached.paired?.mean).toBe(-1)
    expect(JSON.stringify(p)).toBe(copy)
    expect(
      economyOperation({ op: 'economy_balance', economyPlan: p, balance: spec }).reply.balance
    ).toEqual(result)
    expect(() => compareBalance(p, { ...spec, params: { rate: 99 } })).toThrow()
  })
  it('captures actual reads, writes, random rolls and neighboring transactions', () => {
    const p = setup()
    p.rules[0]!.chance = 1
    const result = simulateEconomy(p)
    const audit = explainTransaction(p, '2')
    expect(audit.entries).toEqual(result.journal.filter((v) => v.transaction === '2'))
    expect(audit.frame?.reads).toMatchObject({ level: 2, rate: 2 })
    expect(audit.frame?.states).toEqual([{ key: 'level', before: 2, after: 3 }])
    expect(audit.frame?.draws).toHaveLength(1)
    expect(audit.previous[0]?.transaction).toBe('1')
    expect(audit.next[0]?.transaction).toBe('3')
    expect(
      economyOperation({ op: 'economy_explain', economyPlan: p, transaction: '2' }).reply
        .explanation
    ).toEqual(audit)
    expect(() => explainTransaction(p, '998')).toThrow()
  })
  it('distinguishes delivery, emitted events and adjacent payments', () => {
    const p = setup()
    p.rules[0]!.delay = 1
    p.rules[0]!.emit = 'delivered'
    delete p.rules[0]!.every
    p.rules.push({
      id: 'more',
      name: 'more',
      module: 'root',
      at: 0,
      on: 'delivered',
      postings: [{ resource: 'cash', amount: 1 }]
    })
    const delivery = explainTransaction(p, '2')
    expect(delivery.action).toBe('pay.deliver')
    expect(delivery.frame).toMatchObject({ tick: 0, parent: '1' })
    expect(delivery.children).toEqual(['3'])
    expect(explainTransaction(p, '3').frame?.parent).toBe('2')
  })
  it('shows live numerical formulas, processes and exact outputs at settlement', () => {
    const p = setup(),
      d = blankNumerical()
    d.inputs = [{ id: 'amount', value: 1, name: 'base' }]
    d.formulas = [{ id: 'triple', formula: 'amount*3', name: '×3' }]
    d.processes = [
      {
        id: 'test',
        name: 'test',
        locals: [{ id: 'v', name: 'v', initial: 0 }],
        steps: [{ name: 'act', set: { v: 'triple' } }],
        maxIterations: 1,
        until: 1,
        success: 'v>0'
      }
    ]
    p.simulation = {
      schema: 'simulation@1',
      inputs: { amount: 'rate' },
      outputs: { award: 'triple' },
      processes: [{ rule: 'pay', process: 'test' }],
      snapshot: { numerical: d }
    }
    p.rules[0]!.postings[0]!.amount = 'award'
    const x = explainTransaction(p, '1')
    expect(x.frame?.process?.trace[0]?.values.v).toBe(6)
    expect(x.frame?.numerical?.triple).toBe(6)
    expect(
      numericalDependencies(p, d, new NumericalKernel(d).evaluate(), ['triple']).map((x) => x.id)
    ).toEqual(['amount', 'triple'])
    expect(x.entries[0]?.delta).toBe(6)
    expect(x.events[0]?.outcome).toBe('success')
  })
})

describe('portable economic models and module lookup', () => {
  it('opens a self-contained source library and rejects malformed or unrelated copies', () => {
    const model = setup()
    model.catalog = { ...reference(book), embedded: book }
    expect(embeddedCatalog(parseEconomyModel(JSON.stringify(model)).catalog!)).toEqual(book)
    expect(embeddedCatalog(reference(book))).toBeUndefined()
    model.catalog.embedded = { ...book, revision: 'wrong' }
    expect(() => parseEconomyModel(model)).toThrow(/catalog/i)
    model.catalog.embedded = { ...book, tables: [] }
    expect(() => parseEconomyModel(model)).toThrow(/catalog/i)
  })
  it('shows the complete search path through folded groups and distinguishes child counts', () => {
    const model = setup()
    model.modules.push(
      { id: 'start', name: 'Start', parent: 'root', ports: [] },
      {
        id: 'work',
        name: 'Work',
        parent: 'start',
        ports: [],
        references: [{ id: 'row1', name: 'Copper', source: 'Items', coverage: 'rule' }]
      },
      { id: 'rest', name: 'Rest', parent: 'root', ports: [] }
    )
    model.rules[0]!.module = 'work'
    const tree = moduleIndex(model)
    const folded = new Set(['start'])
    expect(tree.visible('', folded).map((r) => r.node.id)).toEqual(['root', 'start', 'rest'])
    expect(tree.visible('', folded)[0]).toMatchObject({ count: 2, descendants: 3 })
    for (const query of ['Cash', 'pay', 'cOPPer', 'row1', 'cash pay'])
      expect(tree.visible(query, folded).map((r) => r.node.id)).toEqual(['root', 'start', 'work'])
    expect(tree.visible('unknown', folded)).toHaveLength(0)
    expect(tree.branches).toEqual(['start'])
    expect(folded.has('start')).toBe(true)
  })
})

describe('labels and directions in economic diagrams', () => {
  it('resolves linked output aliases, process names and event captions without changing formulas', () => {
    const p = setup()
    const doc = blankNumerical('Data')
    doc.formulas = [{ id: 'count', name: 'Batch count', formula: '4' }]
    doc.processes = [
      { id: 'take', name: 'Collect', locals: [], steps: [], until: 1, success: 1, maxIterations: 1 }
    ]
    p.simulation = {
      schema: 'simulation@1',
      outputs: { result: 'count' },
      snapshot: { numerical: doc }
    }
    p.eventNames = { paid: 'Payment complete' }
    p.rules[0]!.emit = 'paid'
    const labels = labelIndex(p)
    expect(labels.label('result', 'attribute')).toBe('Batch count')
    expect(labels.label('take', 'attribute')).toBe('Collect')
    expect(labels.label('paid', 'event')).toBe('Payment complete')
    expect(labels.label('cash', 'resource')).toBe('Cash')
    expect(labels.label('arbitrary')).toBe('arbitrary')
    expect(labels.expression('result+rate*1e3', (s) => s)).toBe('Batch count+Rate*1e3')
    const live = structuredClone(doc)
    live.formulas[0]!.name = 'New name'
    expect(labelIndex(p, live).label('result')).toBe('New name')
    expect(doc.formulas[0]!.name).toBe('Batch count')
    expect(() => parseEconomyModel({ ...p, eventNames: { paid: '' } })).toThrow()
  })
  it('uses the selected endpoint to distinguish the two directions of a return loop', () => {
    expect(wireDirection('a', 'b', 'a')).toBe('out')
    expect(wireDirection('b', 'a', 'a')).toBe('in')
    expect(wireDirection('a', 'b', 'c')).toBe('both')
  })
})

describe('economic flow endpoints', () => {
  it('keeps three arrows approaching the same side from covering each other', () => {
    const target = { x: 392, y: 286 }
    const tips = [56, 286, 516].map((y, i) => routeLink({ x: 42, y }, target, i).end)
    expect(new Set(tips.map((p) => p.y)).size).toBe(3)
    expect(tips.every((p) => p.y > target.y && p.y < target.y + cardHeight)).toBe(true)
  })
  it('uses visible endpoints for directional gradients in both orientations', () => {
    for (const b of [
      { x: 305, y: 10 },
      { x: 0, y: 230 },
      { x: 700, y: 0 },
      { x: 700, y: 230 },
      { x: 350, y: 230 }
    ]) {
      for (const [a, t] of [
        [{ x: 0, y: 0 }, b],
        [b, { x: 0, y: 0 }]
      ] as const) {
        const link = routeLink(a, t, 0, true)
        expect(link.d.startsWith(`M${link.start.x},${link.start.y} `)).toBe(true)
        const lastPoint = link.d.split(' ').at(-1)?.replace(/^L/, '')
        expect(lastPoint).toBe(`${link.end.x},${link.end.y}`)
        expect(link.start).not.toEqual(link.end)
      }
    }
  })
})
