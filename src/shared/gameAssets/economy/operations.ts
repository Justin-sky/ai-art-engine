import type { BuildDocument } from '../build/types'
import { parseBuild, validateBindings } from '../build/kernel'
import { analyzeBuild, traceDuel } from '../build/analyze'
import type { MxDocument } from '../machinationsV2'
import type { EconomyPlan } from './model'
import {
  boundaryPorts,
  connections,
  distributionCsv,
  journalCsv,
  moduleFlows,
  summarizeExperiment,
  traceEntries,
  valueBreakdown,
  type TraceFilter
} from './analysis'
import { validatePlan, subtree } from './plan'
import type { NumericalDocument } from '../simulation/types'
import { parseNumerical, sampleNumerical, type Values } from '../simulation/numeric'
import { resolveSources } from '../simulation/validate'
import { optimize, type SearchSpec } from '../simulation/optimize'
import { economyTemplate, templateIds, type TemplateId } from './templates'
import { nativePlan } from './native'
import { experiment, compareEconomies, simulateEconomy, explainTransaction } from './experiment'
import { compareBalance, type BalanceSpec } from '../simulation/balance'
import { sweep, type SweepRequest } from './sweep'

export const economyOperations = [
  'economy_templates',
  'economy_inspect',
  'economy_validate',
  'economy_attach',
  'economy_run',
  'economy_compare',
  'economy_trace',
  'economy_export',
  'economy_sweep',
  'economy_optimize',
  'economy_simulation_trace',
  'economy_explain',
  'economy_balance',
  'build_validate',
  'build_run',
  'build_trace',
  'numerical_validate',
  'numerical_run'
]

/** Transport-independent entry point. All operations are pure here. The host
 * decides whether an explicit attach may write a validated plan into a node. */
export function economyOperation(
  args: Record<string, unknown>,
  doc?: MxDocument,
  liveNumbers?: NumericalDocument,
  liveBuild?: BuildDocument
): { reply: Record<string, unknown>; attach?: EconomyPlan } {
  const op = String(args.op)
  const reply = (data: Record<string, unknown>) => ({ reply: { ok: true, op, ...data } })
  const locale = args.locale === 'en' ? 'en' : 'zh'
  const template = String(args.economyTemplate ?? '')
  if (op === 'economy_templates')
    return reply({
      templates: templateIds.map((id) => ({ id, title: economyTemplate(id, locale).title })),
      native: !!doc
    })
  if (!economyOperations.includes(op)) throw new Error('Unknown economy operation: ' + op)
  let numerical = liveNumbers
  let build = liveBuild
  try {
    if (args.numericalDocument !== undefined) numerical = parseNumerical(args.numericalDocument)
    if (args.buildDocument !== undefined) build = parseBuild(args.buildDocument)
    if (op.startsWith('build_')) {
      if (!build) throw new Error('Supply buildDocument or connect a game.build node')
      const d = parseBuild(build)
      if (numerical) validateBindings(d, numerical)
      if (op === 'build_validate') return reply({ issues: [] })
      if (op === 'build_trace') {
        if (!numerical) throw new Error('Supply numericalDocument or connect a game.numerical node')
        return reply({
          trace: traceDuel(
            d,
            numerical,
            String(args.row ?? d.active),
            String(args.column ?? d.active),
            Number(args.seed ?? d.settings.seed)
          )
        })
      }
      const result = analyzeBuild(d, {
        numerical,
        search: args.enumerate !== false,
        matrix: args.matrix !== false
      })
      return reply({ result })
    }
    if (op === 'numerical_validate' || op === 'numerical_run') {
      if (!numerical) throw new Error('Supply numericalDocument or a game.numerical node')
      const d = parseNumerical(numerical)
      if (op === 'numerical_validate') return reply({ issues: [] })
      return reply({
        sample: sampleNumerical(
          d,
          args.numericalInputs as Values | undefined,
          Math.min(200, Number(args.limit ?? 100))
        )
      })
    }
  } catch (e) {
    if (op === 'numerical_validate' || op === 'economy_validate' || op === 'build_validate')
      return reply({ ok: false, issues: [String(e)] })
    throw e
  }
  if (template && template !== 'native' && !templateIds.includes(template as TemplateId))
    throw new Error('Unknown economy template: ' + template)
  if (template && args.economyPlan != null) throw new Error('Choose a plan or a template')
  const raw = args.economyPlan
  const plan: EconomyPlan =
    raw != null
      ? typeof raw === 'string'
        ? JSON.parse(raw)
        : (raw as EconomyPlan)
      : template === 'native'
        ? doc
          ? nativePlan(doc, locale)
          : undefined
        : template
          ? economyTemplate(template as TemplateId, locale)
          : doc?.economy
  if (!plan) throw new Error('Provide economyPlan, economyTemplate, or an attached mx@2 document')
  const issues = validatePlan(plan)
  if (plan.simulation && !issues.length && op === 'economy_validate') {
    try {
      resolveSources(plan.simulation, { native: doc, numerical, build })
    } catch (e) {
      issues.push(String(e))
    }
  }
  if (op === 'economy_validate' || issues.length) return reply({ ok: !issues.length, issues })
  if (op === 'economy_attach') return { ...reply({ plan, applied: false }), attach: plan }
  const format = args.economyFormat ?? 'summary_csv'
  // Exporting a document must not execute its rules, require native simulation
  // context, or pay the cost of the configured Monte Carlo batch.
  if (op === 'economy_export' && format === 'plan_json')
    return reply({ format, content: JSON.stringify(plan, null, 2) })
  if (op === 'economy_export' && format !== 'journal_csv' && format !== 'summary_csv')
    throw new Error('Unknown economy export format')
  const module = String(args.moduleId ?? plan.modules.find((m) => !m.parent)!.id)
  if (!plan.modules.some((m) => m.id === module)) throw new Error('Unknown subsystem: ' + module)
  if (op === 'economy_inspect')
    return reply({
      plan,
      module,
      ports: boundaryPorts(plan, module),
      links: connections(plan, module)
    })
  const scenario =
    typeof args.scenarioId === 'string' ? args.scenarioId : (plan.settings.scenario ?? 'baseline')
  const ids = Array.isArray(args.scenarioIds)
    ? args.scenarioIds.map(String)
    : ['baseline', ...plan.scenarios.map((s) => s.id)]
  const scan = args.scan as SweepRequest | undefined
  const scale =
    op === 'economy_compare' ? ids.length : op === 'economy_sweep' ? (scan?.values?.length ?? 1) : 1
  const { players, runs, ticks } = plan.settings
  const onlySample =
    op === 'economy_trace' ||
    op === 'economy_simulation_trace' ||
    op === 'economy_explain' ||
    (op === 'economy_export' && format === 'journal_csv')
  if (
    players * ticks * (onlySample ? 1 : runs) * scale > 500000 ||
    players * plan.resources.length * scale > 200000
  )
    throw new Error('Interactive request too large. Reduce ticks, players or runs, or use Studio.')
  const req = {
    native: doc,
    numerical,
    build,
    scenario,
    seed: typeof args.seed === 'number' ? args.seed : undefined
  }
  if (op === 'economy_balance')
    return reply({ balance: compareBalance(plan, args.balance as BalanceSpec, req) })
  if (op === 'economy_explain')
    return reply({ explanation: explainTransaction(plan, String(args.transaction ?? ''), req) })
  if (op === 'economy_optimize') {
    const spec = args.search as SearchSpec
    if (!Array.isArray(spec?.axes) || !Array.isArray(spec?.goals))
      throw new Error('Missing search specification')
    if (
      spec.axes.reduce((n, a) => n * (a.values?.length ?? 0), 1) * players * runs * ticks >
      500000
    )
      throw new Error('Interactive search too large. Reduce the grid or use Studio.')
    return reply({ search: optimize(plan, spec, req) })
  }
  if (op === 'economy_sweep') {
    if (!scan || !Array.isArray(scan.values) || !scan.target)
      throw new Error('Missing scan specification')
    return reply({ scan: sweep(plan, scan, req) })
  }
  if (op === 'economy_compare') {
    const results = compareEconomies(plan, ids, { ...req, limit: 0 })
    return reply({ comparisons: results.map(summarizeExperiment) })
  }
  if (!onlySample) {
    const result = experiment(plan, { ...req, limit: 0 })
    if (op === 'economy_export') {
      const content = distributionCsv(plan, [result])
      if (content.length > 2000000) throw new Error('Export too large. Use Studio.')
      return reply({ format, truncated: false, content })
    }
    const sample = result.sample
    return reply({
      summary: summarizeExperiment(result),
      module,
      flows: moduleFlows(plan, sample, module),
      valuation: valueBreakdown(plan, sample),
      timeline: result.timeline,
      participants: sample.actors.slice(0, 25),
      ...(sample.simulation
        ? {
            simulation: {
              sources: sample.simulation.sources,
              count: sample.simulation.count,
              players: sample.simulation.players.slice(0, 25)
            },
            metrics: result.metrics
          }
        : {}),
      standings: sample.standings.slice(0, 50)
    })
  }
  const sample = simulateEconomy(plan, { ...req, limit: 100000 })
  const filter: TraceFilter = {
    module,
    resource: typeof args.resourceId === 'string' ? args.resourceId : undefined,
    owner: args.owner === 'world' || typeof args.owner === 'number' ? args.owner : undefined,
    transaction: typeof args.transaction === 'string' ? args.transaction : undefined,
    period: typeof args.period === 'number' ? args.period : undefined,
    run: typeof args.runId === 'number' ? args.runId : undefined,
    related: args.related === true
  }
  if (filter.resource && !plan.resources.some((r) => r.id === filter.resource))
    throw new Error('Unknown resource: ' + filter.resource)
  if (op === 'economy_trace' || op === 'economy_simulation_trace') {
    const inside = subtree(plan, module)
    const joint = op === 'economy_simulation_trace'
    const list = joint
      ? (sample.simulation?.events ?? []).filter(
          (e) =>
            inside.has(e.module) &&
            (filter.owner == null || filter.owner === e.owner) &&
            (!filter.period || filter.period === e.period) &&
            (filter.run == null || filter.run === e.run) &&
            (!filter.transaction || filter.transaction === e.transaction) &&
            (!args.actionId || e.action === args.actionId) &&
            (!args.eventKind || e.kind === args.eventKind)
        )
      : traceEntries(plan, sample, filter)
    const offset = Number(args.offset ?? 0),
      size = Number(args.limit ?? 100)
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > 1000
    )
      throw new Error('Invalid trace offset or limit')
    return reply({
      scenario,
      seed: sample.seed,
      total: list.length,
      offset,
      truncated: joint ? !!sample.simulation?.truncated : sample.truncated,
      entries: list.slice(offset, offset + size)
    })
  }
  const content = journalCsv(plan, sample, filter)
  if (content.length > 2000000) throw new Error('Filter the export or use paginated economy_trace')
  return reply({ format, truncated: format === 'journal_csv' && sample.truncated, content })
}
