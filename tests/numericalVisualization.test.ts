import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  useNumerical,
  type NumericEditor
} from '../src/renderer/src/components/dive/machinations/simulation/state'
import { createMxRng, parseMxExpression } from '../src/shared/gameAssets/machinationsV2'
import {
  assertNumerical,
  blankNumerical,
  isFormulaKey,
  NumericalKernel,
  processSeed,
  sampleNumerical
} from '../src/shared/gameAssets/simulation/numeric'
import {
  children,
  formulaOperation,
  formulaPreview,
  formulaText,
  inspectFormula
} from '../src/shared/gameAssets/simulation/formulaTree'
import type { NumberProcess } from '../src/shared/gameAssets/simulation/types'
import { rename } from '../src/renderer/src/components/dive/machinations/simulation/editor'
import {
  dependencyLayout,
  formulaDependencies,
  replayState
} from '../src/renderer/src/components/dive/machinations/simulation/inspection'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (id: string) => id }) }))
vi.mock(
  '../src/renderer/src/components/dive/machinations/simulation/numerical.worker?worker',
  () => ({
    default: class {}
  })
)

function fixture() {
  const doc = blankNumerical()
  const p: NumberProcess = {
    id: 'test',
    name: 'Battle',
    maxIterations: 3,
    until: 'iteration == 2',
    success: 'hit > crit',
    locals: [
      { id: 'hit', name: 'Hit', initial: 0 },
      { id: 'crit', name: 'Critical', initial: 0 }
    ],
    steps: [{ name: 'Attack', set: { hit: 'randint(1,100)', crit: 'randint(1,100)' } }]
  }
  doc.processes.push(p)
  return { doc, p }
}

describe('numerical visualization', () => {
  it('protects the formula limit and refreshes linked values on edit and undo', async () => {
    const { doc } = fixture()
    doc.formulas = Array.from({ length: 512 }, (_, i) => ({
      id: 'formula' + i,
      name: 'Formula ' + i,
      formula: i ? 'formula' + (i - 1) + '+1' : '1'
    }))
    const src = JSON.stringify(doc)
    const write = vi.fn()
    let editor!: NumericEditor
    await renderToString(
      createSSRApp({
        setup() {
          editor = useNumerical(() => src, write)
          return () => h('div')
        }
      })
    )
    expect(editor.full('formulas')).toBe(true)
    editor.add('formulas')
    editor.duplicate('formulas', 511)
    expect(editor.doc.formulas.length).toBe(512)
    expect(write).not.toHaveBeenCalled()
    expect(editor.values.formula511).toBe(512)
    editor.doc.formulas[0]!.formula = '2'
    editor.commit()
    expect(editor.values.formula511).toBe(513)
    editor.undo()
    expect(editor.values.formula511).toBe(512)
    editor.redo()
    expect(editor.values.formula511).toBe(513)
    editor.doc.formulas[0]!.formula = 'iteration'
    editor.commit()
    expect(editor.error).toContain('unknown variable iteration')
    expect(editor.values.formula511).toBeUndefined()
  })
  it('keeps invalid source text for recovery without writing the empty fallback', async () => {
    const { doc } = fixture()
    doc.inputs.push({ id: 'd6', name: 'Damage', value: 100 })
    const src = JSON.stringify(doc)
    const write = vi.fn()
    let editor!: NumericEditor
    const app = createSSRApp({
      setup() {
        editor = useNumerical(() => src, write)
        return () => h('div')
      }
    })
    await renderToString(app)
    expect(editor.locked).toContain('d6')
    expect(editor.raw).toBe(src)
    editor.commit()
    editor.reset()
    editor.openJson('{')
    expect(editor.raw).toBe('{')
    editor.go('files')
    expect(editor.raw).toBe(src)
    expect(write).not.toHaveBeenCalled()
    editor.openJson(src.replace('d6', 'damage'))
    expect(editor.locked).toBe('')
    expect(write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        inputs: [{ id: 'damage', name: 'Damage', value: 100 }]
      })
    )
  })
  it('keeps all operands when changing variadic operations and refuses lossy conversions', () => {
    const node = parseMxExpression('max(1,2,100)')!
    const text = formulaText(formulaOperation('sum', node, false)!)
    expect(text).toEqual('sum(1,2,100)')
    expect(inspectFormula(text, {}).value).toBe(103)
    expect(formulaOperation('+', node, false)).toBeUndefined()
    expect(formulaText(formulaOperation('abs', node, true)!)).toBe('abs(max(1,2,100))')
    expect(formulaText(formulaOperation('round', parseMxExpression('log(1,2)'), false)!)).toBe(
      'round(1,2)'
    )
  })
  it('distinguishes executed vectors and matrix rows from skipped expression branches', () => {
    const t = inspectFormula('if(1,sum([2,3]),sum([4,5]))', {})
    const [, yes, no] = children(t.root!)
    expect(t.value).toBe(5)
    expect(t.trace.get(children(yes!)[0]!)).toEqual([2, 3])
    expect(t.trace.has(children(no!)[0]!)).toBe(false)
    const m = inspectFormula('[[2,3],[4,5]][1][0]', {})
    const row = children(m.root!)[0]!
    expect(m.trace.get(row)).toEqual([4, 5])
    expect(m.value).toBe(4)
    const minus = inspectFormula('-5', {})
    expect(minus.trace.get(children(minus.root!)[0]!)).toBe(5)
  })
  it('keeps random draws and outcomes stable across a local rename', () => {
    const { doc, p } = fixture()
    const old = sampleNumerical(doc).results[0]!.sample
    expect(rename(doc, p.locals[0]!, 'attack', p)).toBe(true)
    expect(Object.keys(p.steps[0]!.set)).toEqual(['attack', 'crit'])
    const changed = sampleNumerical(doc).results[0]!.sample
    expect(changed.success).toBe(old.success)
    expect(changed.trace.map((t) => t.values.attack)).toEqual(old.trace.map((t) => t.values.hit))
    expect(changed.trace.map((t) => t.values.crit)).toEqual(old.trace.map((t) => t.values.crit))
  })
  it('rejects variable IDs that would turn into dice while allowing identifiers with digit prefixes', () => {
    const { doc, p } = fixture()
    expect(isFormulaKey('D20')).toBe(false)
    expect(rename(doc, p.locals[0]!, 'd6', p)).toBe(false)
    doc.inputs.push({ id: 'd6', name: 'Damage', value: 100 })
    expect(() => assertNumerical(doc)).toThrow(/reserved for dice: d6/)
    doc.inputs[0]!.id = 'd6_damage'
    doc.id = 'D20'
    p.steps[0]!.set.hit = 'd6_damage'
    expect(sampleNumerical(doc).results[0]!.sample.values.hit).toBe(100)
    expect(inspectFormula('D6', {}, true).root?.t).toBe('dice')
  })
  it('keeps a replay aligned with live writes, skipped conditions, duplicate step names and randoms', () => {
    const { doc, p } = fixture()
    p.locals[0]!.initial = 'random()'
    p.steps[0]!.when = 'random() >= 0'
    p.steps[0]!.set.crit = 'hit + random()'
    p.steps.unshift({ name: 'Attack', when: 'iteration > 1', set: { hit: 'random()' } })
    const sample = sampleNumerical(doc).results[0]!.sample
    expect(sample.trace[0]).toMatchObject({ index: 0, skipped: true, values: {} })
    const { before, after, frame } = replayState(sample, 3)
    expect(before.hit).toBe(sample.trace[2]!.values.hit)
    expect(frame).toMatchObject({ iteration: 2, index: 1, skipped: false })
    const seed = processSeed(doc.seed, p.id)
    const context = formulaPreview(doc, undefined, p, undefined, frame!.index, 'crit', {
      iteration: frame!.iteration,
      seed,
      offset: frame!.offset!,
      values: before
    })
    const vars = Object.fromEntries(context.variables.map((v) => [v.id, v.value]))
    expect(vars.iteration).toBe(2)
    expect(inspectFormula('hit + random()', vars, true, seed, context.offset).value).toBe(
      after.crit
    )
    const kernel = new NumericalKernel(doc)
    const noTrace = kernel.run(p.id, kernel.evaluate(), createMxRng(seed))
    expect(noTrace.initial).toBeUndefined()
    expect(noTrace.values).toEqual(after)
    expect(noTrace.success).toBe(sample.success)
    const short = sampleNumerical(doc, {}, 1).results[0]!.sample
    expect(short.truncated).toBe(true)
    expect(short.values).toEqual(sample.values)
  })
  it('connects lookup tables, inputs and conditional formula chains, keeping table IDs separate', () => {
    const doc = blankNumerical()
    doc.inputs.push({ id: 'level', name: 'Level', value: 2 })
    doc.tables.push({
      id: 'level',
      name: 'Scale',
      columns: [
        { id: 'x', name: 'X' },
        { id: 'y', name: 'Y' }
      ],
      rows: [
        { x: 1, y: 10 },
        { x: 3, y: 30 }
      ]
    })
    doc.formulas.push(
      {
        id: 'damage',
        name: 'Damage',
        formula: 'level',
        curve: { table: 'level', x: 'x', y: 'y', mode: 'linear' }
      },
      { id: 'score', name: 'Score', formula: 'if(level,damage,0)' }
    )
    expect(new NumericalKernel(doc).evaluate().score).toBe(20)
    const graph = formulaDependencies(doc)
    expect(graph.nodes.get('damage')!.parents).toEqual(['level', '@level'])
    expect(graph.nodes.get('level')!.users).toEqual(['damage', 'score'])
    expect(graph.nodes.get('score')!.level).toBe(2)
    expect(dependencyLayout(graph, graph.nodes.get('score')!).wires.length).toBe(4)
    doc.formulas.push({ id: 'draft', name: 'Draft', formula: 'missing * 3' })
    expect(formulaDependencies(doc).nodes.get('missing')?.kind).toBe('missing')
  })
  it('restricts large dependency graphs to the selected neighborhood', () => {
    const doc = blankNumerical()
    for (let i = 0; i < 512; i++)
      doc.formulas.push({ id: 'f' + i, name: 'F' + i, formula: i ? 'f' + (i - 1) : 1 })
    const graph = formulaDependencies(doc)
    const layout = dependencyLayout(graph, graph.nodes.get('f100')!)
    expect(layout.local).toBe(true)
    expect([...layout.positions.keys()]).toEqual(['f99', 'f100', 'f101'])
    expect(layout.wires.length).toBe(2)
  })
})
