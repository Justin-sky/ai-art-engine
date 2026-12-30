import type { BuildDocument } from '../build/types'
import {
  createEmptyMxDocument,
  createMxNode,
  type MxDocument,
  type MxForecastResult
} from '../machinationsV2'
import type { EconomyPlan } from './model'
import type { NumericalDocument } from '../simulation/types'
import { renderMxPreviewRgba } from '../machinationsV2Export'
import { connections, distributionCsv, summarizeExperiment, valueBreakdown } from './analysis'
import { experiment } from './experiment'
import { renderEconomyPreview } from './preview'

/** Render an overview for game.economyModel. The optional mechanism is a read-only input. */
export function buildEconomyOutput(
  plan: EconomyPlan,
  native?: MxDocument,
  numerical?: NumericalDocument,
  build?: BuildDocument
) {
  const result = experiment(plan, {
    native,
    numerical,
    build,
    // Use the same sample detail budget as the interactive experiment.
    limit: 20000,
    track: plan.settings.track ?? plan.resources[0]?.id
  })
  const { runs, seed, sample, timeline } = result
  const steps = plan.settings.ticks
  const view = createEmptyMxDocument(plan.title)
  // A thumbnail must remain legible even when a plan has hundreds of leaves.
  // Descend through single-child wrappers, then show only immediate siblings.
  let parent = plan.modules.find((m) => !m.parent)!
  let visible = plan.modules.filter((m) => m.parent === parent.id)
  while (visible.length === 1) {
    parent = visible[0]!
    visible = plan.modules.filter((m) => m.parent === parent.id)
  }
  if (!visible.length) visible = [parent]
  const cols = Math.ceil(Math.sqrt(visible.length))
  for (const [index, m] of visible.entries()) {
    const node = createMxNode(
      'pool',
      m.x ?? (index % cols) * 200,
      m.y ?? Math.floor(index / cols) * 135,
      m.name
    )
    node.id = m.id
    view.nodes.push(node)
  }
  for (const link of connections(plan, parent.id))
    view.edges.push({
      id: 'link_' + view.edges.length,
      kind: link.signals.some((s) => s.kind === 'resource') ? 'resource' : 'state',
      from: link.from,
      to: link.to,
      formula: '1'
    })
  const r = plan.resources.find((r) => r.id === timeline?.resource)
  const forecast: Omit<MxForecastResult, 'sourceSinkRatio'> & { sourceSinkRatio: null } = {
    runs,
    steps,
    seed,
    scenarioId: result.scenario,
    sourceSinkRatio: null,
    endHitRate: sample.metrics.clearRate ?? 0,
    endStepP50: null,
    endReasons: {},
    series:
      timeline && r
        ? [
            {
              nodeId: r.id,
              label: r.name,
              color: r.color || '#147e88',
              p10: timeline.values.map((d) => d.p10),
              p50: timeline.values.map((d) => d.p50),
              p90: timeline.values.map((d) => d.p90),
              mean: timeline.values.map((d) => d.mean),
              histogram: [],
              finalValues: []
            }
          ]
        : []
  }
  const summary = summarizeExperiment(result)
  const rendered =
    renderEconomyPreview(plan, result, summary.balanced) ??
    renderMxPreviewRgba(view, {
      ...forecast,
      steps: (timeline?.steps.length ?? 1) - 1
    })
  const report = [
    plan.title,
    result.scenario,
    `${result.players} players × ${runs} runs × ${steps} ticks`,
    r ? `${r.name} P50 ${result.resources[r.id]!.closing.p50} ${r.unit}` : '',
    summary.balanced ? 'Reconciled' : 'Check balances',
    sample.truncated ? 'Partial journal' : ''
  ]
    .filter(Boolean)
    .join(' | ')
  const economyPayloadJson = JSON.stringify({
    kind: 'economy_model_bundle',
    schemaVersion: 1,
    plan,
    forecast: { ...forecast, sampleSteps: timeline?.steps },
    economy: result,
    valuation: valueBreakdown(plan, sample),
    telemetryCsv: distributionCsv(plan, [result])
  })
  return { rendered, report, economyPayloadJson, runs, seed, steps }
}
