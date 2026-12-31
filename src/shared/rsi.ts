/** Only the host may set budgets, verification requirements and learning permissions. */
export interface RsiConfig {
  criteria: string
  maxRounds: number
  maxStalls: number
  minutes: number
  maxTokens: number
  /** Target characters per reviewer request. All remaining changes go to subsequent batches. */
  reviewBatchChars?: number
  maxUsd?: number
  inputUsdPerMillion?: number
  outputUsdPerMillion?: number
  allowEdits: boolean
  learn: boolean
  evolve: boolean
  checks?: RsiCheck[]
}

/** Absolute cumulative caps for a single manual continuation. */
export type RsiBudget = Pick<RsiConfig, 'maxTokens' | 'minutes' | 'maxUsd'>

export type RsiCheck = {
  path: string
  kind: 'includes' | 'excludes' | 'json' | 'javascript'
  value?: string
}

export function defaultRsiConfig(): RsiConfig {
  return {
    criteria: '',
    maxRounds: -1,
    maxStalls: -1,
    minutes: -1,
    maxTokens: -1,
    maxUsd: -1,
    allowEdits: false,
    learn: true,
    evolve: true
  }
}

export interface RsiStrategy {
  guidance: string
  toolOrder: ('search' | 'read')[]
  steps: string[]
}

export interface RsiLesson {
  title: string
  skill: string
  workflow: string[]
}

export interface RsiLibrary {
  enabled: boolean
  lessons: (RsiLesson & { id: string; at: number })[]
  versions: (RsiStrategy & { id: string; at: number; wins: number; ties: number })[]
  activeId?: string
}

export type RsiLibraryAction = 'list' | 'enable' | 'disable' | 'rollback' | 'clear'
export interface RsiLibraryInput {
  workspace: string
  action: RsiLibraryAction
}

/** Keep the -1 sentinel in settings and IPC. Infinity is only for local comparisons. */
export function rsiCeiling(value: number | undefined): number {
  return value === undefined || value === -1 ? Infinity : value
}

export function validateRsiConfig(config: RsiConfig): boolean {
  const integer = (n: number) => n === -1 || (Number.isSafeInteger(n) && n > 0)
  const price = (n?: number) => typeof n === 'number' && Number.isFinite(n) && n > 0
  return Boolean(
    config &&
    typeof config.criteria === 'string' &&
    config.criteria.length <= 2000 &&
    integer(config.maxRounds) &&
    integer(config.maxStalls) &&
    integer(config.minutes) &&
    integer(config.maxTokens) &&
    (config.reviewBatchChars === undefined ||
      (Number.isSafeInteger(config.reviewBatchChars) && config.reviewBatchChars >= 1024)) &&
    [config.allowEdits, config.learn, config.evolve].every((v) => typeof v === 'boolean') &&
    (config.maxUsd === undefined ||
      config.maxUsd === -1 ||
      (price(config.maxUsd) &&
        price(config.inputUsdPerMillion) &&
        price(config.outputUsdPerMillion))) &&
    (config.checks === undefined ||
      (Array.isArray(config.checks) &&
        config.checks.length <= 20 &&
        config.checks.every(
          (check) =>
            check &&
            typeof check.path === 'string' &&
            check.path.trim() &&
            check.path.length <= 500 &&
            ['includes', 'excludes', 'json', 'javascript'].includes(check.kind) &&
            (check.kind === 'json' ||
              check.kind === 'javascript' ||
              (typeof check.value === 'string' &&
                check.value.length > 0 &&
                check.value.length <= 2000))
        )))
  )
}

export interface RsiProgress {
  stage:
    | 'baseline'
    | 'propose'
    | 'test'
    | 'evaluate'
    | 'verify'
    | 'accept'
    | 'rollback'
    | 'approve'
    | 'learn'
    | 'evolve'
    | 'done'
  score: number
  round: number
  stalls: number
  tokens: number
  budget?: { kind: 'tokens' | 'time' | 'cost'; required: number }
  retry?: { attempt: number; maxTokens: number }
  usd?: number
  elapsedMs: number
  files: string[]
  history: { round: number; score: number; accepted: boolean; reason: string }[]
  learned?: boolean
  evolution?: { wins: number; ties: number; losses: number; accepted: boolean }
}

export function extendRsiConfig(config: RsiConfig, next: RsiBudget): RsiConfig {
  const result = { ...config, minutes: next.minutes, maxTokens: next.maxTokens }
  if (next.maxUsd === undefined) delete result.maxUsd
  else result.maxUsd = next.maxUsd
  return result
}

/** A continuation can only raise existing caps. No pricing, permissions or checks travel here. */
export function validRsiExtension(
  config: RsiConfig,
  progress: RsiProgress,
  next: RsiBudget
): boolean {
  const limit = progress?.budget
  if (
    !limit ||
    !next ||
    typeof next !== 'object' ||
    Array.isArray(next) ||
    Object.keys(next).some((key) => !['maxTokens', 'minutes', 'maxUsd'].includes(key)) ||
    !validateRsiConfig(config) ||
    !validateRsiConfig(extendRsiConfig(config, next)) ||
    (rsiCeiling(config.maxUsd) !== Infinity && next.maxUsd === undefined)
  )
    return false
  const tokens = rsiCeiling(next.maxTokens),
    minutes = rsiCeiling(next.minutes),
    cost = rsiCeiling(next.maxUsd)
  if (
    tokens < rsiCeiling(config.maxTokens) ||
    tokens <= progress.tokens ||
    minutes < rsiCeiling(config.minutes) ||
    minutes * 60000 <= progress.elapsedMs ||
    cost < rsiCeiling(config.maxUsd) ||
    cost <= (progress.usd ?? 0)
  )
    return false
  if (limit.kind === 'tokens')
    return tokens > rsiCeiling(config.maxTokens) && tokens >= limit.required
  if (limit.kind === 'time')
    return minutes > rsiCeiling(config.minutes) && minutes >= limit.required
  return limit.kind === 'cost' && cost > rsiCeiling(config.maxUsd) && cost >= limit.required
}
