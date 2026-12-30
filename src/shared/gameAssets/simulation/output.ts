import { sampleNumerical, parseNumerical } from './numeric'
import type { NumericalDocument } from './types'

export function numericalBundle(
  document: NumericalDocument,
  economyModelBrief?: string,
  limit?: number
) {
  const sample = sampleNumerical(document, {}, limit)
  return {
    kind: 'numerical_bundle' as const,
    schemaVersion: 1,
    document,
    sample,
    ...(economyModelBrief ? { economyModelBrief } : {})
  }
}
type Bundle = ReturnType<typeof numericalBundle>
const fmt = (n: number) => Number(n.toPrecision(7))
export function numericalBrief(raw: Record<string, unknown>) {
  if (raw.kind !== 'numerical_bundle' && raw.schema !== 'numerical@1') return ''
  const d = parseNumerical(raw)
  const sample = raw.kind === 'numerical_bundle' ? (raw as unknown as Bundle).sample : undefined
  const rows = ['## ' + d.title + ' · ' + d.revision, d.notes ?? '']
  for (const q of [...d.inputs, ...d.formulas]) {
    const v = sample?.values?.[q.id] ?? ('value' in q ? q.value : undefined)
    rows.push(
      '- ' +
        q.name +
        ' [' +
        q.id +
        '] ' +
        (v != null ? fmt(v) + ' ' + (q.unit ?? '') : '') +
        ('formula' in q
          ? ' = ' + q.formula + (q.curve ? ' → ' + q.curve.table + '.' + q.curve.y : '')
          : '')
    )
  }
  for (const t of d.tables)
    rows.push(
      '- ' +
        t.name +
        ' [' +
        t.id +
        '] ' +
        t.rows.length +
        ' × ' +
        t.columns.map((c) => c.name + ' [' + c.id + ']').join(', ')
    )
  for (const p of d.processes) {
    const result = sample?.results?.find((x) => x.id === p.id)
    rows.push(
      '### ' +
        p.name +
        ' [' +
        p.id +
        ']' +
        (result ? ' · ' + fmt(result.rate * 100) + '% · n=' + d.runs : '')
    )
    for (const step of p.steps)
      rows.push(
        '- ' +
          step.name +
          (step.when != null ? ' [' + step.when + ']' : '') +
          ' ' +
          Object.entries(step.set)
            .map(([key, v]) => key + ' = ' + v)
            .join(', ')
      )
    rows.push('≤ ' + p.maxIterations + ' · ' + p.until + ' → ' + p.success)
  }
  rows.push(String(raw.economyModelBrief ?? ''))
  return rows.filter(Boolean).join('\n')
}

/** Match the numerical editor preview using a headless-safe RGBA output. */
function preview(b: Bundle) {
  const width = 640,
    height = 360
  const data = new Uint8ClampedArray(width * height * 4)
  const rect = (x: number, y: number, w: number, h: number, c: number[]) => {
    for (let j = Math.max(0, Math.round(y)); j < Math.min(height, Math.round(y + h)); j++)
      for (let i = Math.max(0, Math.round(x)); i < Math.min(width, Math.round(x + w)); i++) {
        const p = (j * width + i) * 4
        data[p] = c[0]!
        data[p + 1] = c[1]!
        data[p + 2] = c[2]!
        data[p + 3] = 255
      }
  }
  rect(0, 0, width, height, [23, 29, 34])
  const nums = Object.values(b.sample.values).slice(0, 24)
  const max = Math.max(1, ...nums.map(Math.abs))
  const step = (width - 64) / Math.max(nums.length, 1)
  for (let i = 0; i < 5; i++)
    rect(32, 36 + i * 54, width - 64, 1, i === 2 ? [106, 128, 145] : [44, 53, 64])
  nums.forEach((v, i) => {
    const size = Math.max(2, Math.abs(v / max) * 107),
      w = Math.max(3, Math.min(50, step * 0.65))
    rect(
      32 + step * (i + 0.5) - w / 2,
      v < 0 ? 145 : 144 - size,
      w,
      size,
      v < 0 ? [231, 141, 92] : [75, 188, 174]
    )
  })
  b.sample.results.slice(0, 4).forEach((r, i) => {
    rect(32, 278 + i * 16, width - 64, 8, [54, 65, 81])
    rect(32, 278 + i * 16, (width - 64) * r.rate, 8, [122, 166, 239])
  })
  return { width, height, data }
}
export function buildNumericalOutput(document: NumericalDocument, brief?: string) {
  const bundle = numericalBundle(document, brief)
  const report = [
    document.title,
    document.revision,
    document.inputs.length + ' inputs',
    document.tables.length + ' tables',
    document.formulas.length + ' formulas',
    document.processes.length + ' processes',
    ...bundle.sample.results.map((q) => q.id + ' ' + fmt(q.rate * 100) + '%')
  ].join(' | ')
  return {
    rendered: preview(bundle),
    report,
    steps: Math.max(1, ...document.processes.map((p) => p.maxIterations)),
    seed: document.seed,
    runs: document.runs,
    economyPayloadJson: JSON.stringify(bundle)
  }
}
