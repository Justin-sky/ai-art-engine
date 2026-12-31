import { describe, expect, it } from 'vitest'
import { analyzeBuild, measureImpact, traceDuel } from '@shared/gameAssets/build/analyze'
import { blankBuild } from '@shared/gameAssets/build/kernel'
import { blankNumerical, NumericalKernel } from '@shared/gameAssets/simulation/numeric'

function numbers() {
  const doc = blankNumerical()
  doc.inputs = [
    { id: 'powerA', name: 'A', value: 2 },
    { id: 'powerB', name: 'B', value: 5 }
  ]
  doc.formulas = Array.from({ length: 512 }, (_, i) => ({
    id: 'damage' + i,
    name: 'Damage ' + i,
    formula: i ? 'damage' + (i - 1) + '+1' : 'powerA+powerB'
  }))
  doc.processes = [
    {
      id: 'combat',
      name: 'Combat',
      locals: [
        { id: 'roll', name: 'Roll', initial: 'randint(1,10)' },
        { id: 'total', name: 'Total', initial: 'damage511+iteration+roll' }
      ],
      steps: [{ name: 'Hit', set: { total: 'total+powerA+iteration' } }],
      maxIterations: 5,
      until: 'iteration==3',
      success: 'total>damage511'
    }
  ]
  return doc
}

describe('combat trial isolation with large formula dictionaries', () => {
  it('resets the frame, keeps separate draws and never writes into shared or frozen inputs', () => {
    const kernel = new NumericalKernel(numbers())
    const inputs = kernel.evaluate()
    const snapshot = { ...inputs }
    const first = kernel.run('combat', inputs, () => 0, 8)
    expect(first).toMatchObject({
      initial: { roll: 1, total: 519 },
      iterations: 3,
      success: true,
      values: { roll: 1, total: 531 }
    })
    expect(first.trace.map((frame) => frame.values.total)).toEqual([522, 526, 531])
    expect(kernel.run('combat', inputs, () => 0.99).values).toEqual({ roll: 10, total: 540 })
    expect(kernel.run('combat', inputs, () => 0, 8)).toEqual(first)
    expect(inputs).toEqual(snapshot)
    Object.freeze(inputs)
    expect(kernel.run('combat', inputs, () => 0, 8)).toEqual(first)
    const frame = Object.freeze({ ...snapshot, total: -1, roll: 0, iteration: 99 })
    expect(kernel.run('combat', frame, () => 0, 8)).toEqual(first)
  })

  it('reads mapped inputs, formulas, final locals and iteration in the draw predicate on both seats', () => {
    const doc = blankBuild()
    doc.attributes = [{ id: 'power', name: 'Power', value: 2 }]
    doc.slots = [{ id: 'weapon', name: 'Weapon', capacity: 1, min: 0 }]
    doc.components = [
      {
        id: 'blade',
        name: 'Blade',
        tags: [],
        slots: ['weapon'],
        limit: 1,
        cost: 0,
        effects: [{ target: 'power', op: 'add', amount: 3 }]
      }
    ]
    doc.loadouts.push({ id: 'other', name: 'Other', picks: { weapon: ['blade'] } })
    doc.settings.runs = 4
    doc.bindings = {
      process: 'combat',
      self: { powerA: 'power' },
      other: { powerB: 'power' },
      draw: 'powerA<powerB && iteration==3 && total==damage511+roll+3*powerA+6'
    }
    const numerical = numbers()
    const report = analyzeBuild(doc, { numerical, search: false })
    expect(report.matrix[0]).toMatchObject({ games: 8, wins: 0, losses: 4, draws: 4 })
    const sample = measureImpact(doc, numerical, 'other')
    expect(sample.cell).toEqual(report.matrix[0])
    expect(sample.trace).toEqual(traceDuel(doc, numerical, doc.active, 'other'))
    expect(sample.trace.draw).toBe(true)
    expect(sample.trace.inputs).toMatchObject({ powerA: 2, powerB: 5, damage511: 518 })
    expect(Object.keys(sample.trace.inputs)).toHaveLength(514)
    expect(traceDuel(doc, numerical, 'other', doc.active).draw).toBe(false)
  })
})
