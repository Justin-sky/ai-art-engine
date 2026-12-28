import { describe, expect, it } from 'vitest'
import type { MxDomainDataTable } from '../src/shared/gameAssets'
import { planNumericalPaste } from '../src/renderer/src/components/dive/machinations/numericalGrid'

const table: MxDomainDataTable = {
  id: 'reward',
  title: 'Reward',
  category: 'Loot',
  description: '',
  columns: ['id', 'coins', 'xp'].map((key) => ({ key, label: key })),
  rows: [
    { id: 'A', coins: 5, xp: 10 },
    { id: 'B', coins: 10, xp: 20 }
  ]
}

describe('Numerical workbench spreadsheet edits', () => {
  it('keeps neighboring values and allocates rows for a multi-cell selection', () => {
    const plan = planNumericalPaste(table, 1, 1, '0\t20\r\n012\t\r\n', false)
    expect(plan).toEqual({
      count: 2,
      rows: [table.rows[0], { id: 'B', coins: '0', xp: '20' }, { id: '', coins: '012', xp: '' }]
    })
    expect(table.rows).toHaveLength(2)
    expect(table.rows[1]?.coins).toBe(10)
  })

  it('leaves a normal single cell paste to the text input', () => {
    expect(planNumericalPaste(table, 0, 1, '1,500', true)).toBeNull()
  })

  it('rejects multi-cell writes that could silently drop or shift values', () => {
    expect(planNumericalPaste(table, 0, 1, '1\t2\t3', false)).toBe('tooWide')
    expect(planNumericalPaste(table, 0, 1, '2\n3', true)).toBe('filtered')
    expect(planNumericalPaste(table, 0, 0, '"a\nb"\t10', false)).toBe('multiline')
  })
})
