import { economyLabels } from '../../i18n/locales/economy'
import type { EconomyPlan, Experiment } from './model'
import { numericalBrief } from '../simulation/output'

/** A graph downstream of an economic plan needs unit-labelled totals. Never
 * turn a missing numerical workbench into an unrelated gameplay preset. */
export function economyBrief(input: Record<string, unknown>, locale = 'zh'): string {
  if (input.kind === 'numerical_bundle' || input.schema === 'numerical@1')
    return numericalBrief(input)
  // A mechanics document may carry a model for explicit import. Only a
  // standalone plan, a new bundle or a legacy *result* describes an economy.
  const model = input.kind === 'economy_model_bundle'
  const combined = input.kind === 'machinations_economy_bundle' && !!input.economy
  const p = model
    ? (input.plan as EconomyPlan | undefined)
    : input.schema === 'economy@1'
      ? (input as unknown as EconomyPlan)
      : combined
        ? (input.document as { economy?: EconomyPlan } | undefined)?.economy
        : undefined
  if (
    p?.schema !== 'economy@1' ||
    !p.settings ||
    !Array.isArray(p.modules) ||
    !Array.isArray(p.rules) ||
    !Array.isArray(p.resources)
  )
    return ''
  const report = model || combined ? (input.economy as Experiment | undefined) : undefined
  const s = report?.sample
  const t = economyLabels(locale.toLowerCase().startsWith('en') ? 'en' : 'zh')
  const str = (v: unknown) =>
    String(v ?? '')
      .replace(/[\r\n|]+/g, ' ')
      .trim()
      .slice(0, 160)
  const resources = new Map(p.resources.map((r) => [r.id, r]))
  const names = new Map(p.modules.map((m) => [m.id, m.name]))
  const root = p.modules.find((m) => !m.parent)?.id
  const { ticks, players, runs, seed } = p.settings
  const list = [
    '## ' + t.accountBrief + ' · ' + str(p.title) + ' (' + str(p.revision) + ')',
    t.clockInputs +
      ' · ' +
      [ticks, players, report?.runs ?? runs, report?.seed ?? seed].join(' / '),
    t.economicInputs + ' · ' + str(report?.scenario ?? p.settings.scenario ?? 'baseline'),
    t.estimates,
    str(p.notes),
    '### ' + t.subSystems,
    ...p.modules
      .filter((m) => m.parent === root)
      .map((m) => '- ' + str(m.name) + ' · ' + str(m.description)),
    ...(p.overview ?? [])
      .filter((l) => p.modules.some((m) => m.id === l.from && m.parent === root))
      .map(
        (l) => '- ' + str(names.get(l.from)) + ' → ' + str(names.get(l.to)) + ' · ' + str(l.label)
      ),
    '### ' + t.balanceRows,
    s ? [t.sampleColumns, t.transfers, t.closing].join(' / ') : t.noSample
  ]
  const ledger = new Map(s?.balances?.map((r) => [r.resource, r]))
  for (const r of p.resources) {
    const b = ledger.get(r.id)
    const row = b
      ? [
          r.unit,
          b.opening,
          b.issued,
          b.consumed,
          b.incoming,
          b.outgoing,
          b.expired,
          b.adjustments,
          b.lost,
          b.closing,
          report?.resources?.[r.id]?.closing?.p50
        ]
      : [r.unit, r.initial]
    list.push('- ' + str(r.name) + ' [' + r.id + '] · ' + row.map(str).join(' / '))
  }
  const describe = (k: string, v: string | number) =>
    str(resources.get(k)?.name ?? k) + ' ' + str(v)
  if (p.milestones?.length) {
    list.push('### ' + t.activityTiers)
    for (const m of p.milestones)
      list.push(
        '- ' +
          (m.track ?? 'achievement') +
          (m.track === 'rank' ? ' ≤ ' : ' ≥ ') +
          m.threshold +
          ' · ' +
          Object.entries(m.grants)
            .map(([k, v]) => describe(k, v))
            .join(', ')
      )
  }
  list.push('### ' + t.exampleRules)
  for (const r of p.rules) {
    const deltas = r.postings.map((x) => describe(x.resource, x.amount)).join(', ')
    const when = r.when ? ' · ' + str(r.when) : ''
    list.push(
      '- ' +
        str(names.get(r.module)) +
        ' / ' +
        str(r.name) +
        ' [' +
        str(r.evidence ?? 'assumed') +
        '] · ' +
        deltas +
        when
    )
  }
  // Keep previews bounded. The full plan and ledger are available as JSON.
  const brief = list.filter(Boolean).join('\n')
  return brief.length > 16000
    ? brief.slice(0, 15900).split('\n').slice(0, -1).join('\n') + '\n… ' + t.fullPlan
    : brief
}
