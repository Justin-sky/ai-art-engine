import {
  normalizeGamePlaytestPlan,
  type GamePlaytestPlan,
  type GamePlaytestResult,
  type GameSceneObject
} from '@shared/gameRuntime'

export const defaultScenario = JSON.stringify(
  {
    seed: 'run-1',
    steps: [{ code: 'ArrowRight', frames: 48 }],
    assertions: [{ path: 'score', op: 'gte', value: 1 }]
  },
  null,
  2
)
export function scenario(raw: string) {
  try {
    const data = JSON.parse(raw)
    if (
      !data ||
      Array.isArray(data) ||
      typeof data !== 'object' ||
      !Array.isArray(data.assertions) ||
      data.assertions.length === 0
    )
      return
    return normalizeGamePlaytestPlan(data) ?? undefined
  } catch {
    return
  }
}

export interface GameTrial {
  range: number
  train: GamePlaytestResult
  heldOut?: GamePlaytestResult
}
type Probe = (object: GameSceneObject, plan: GamePlaytestPlan) => Promise<GamePlaytestResult | null>
function passed(result: GamePlaytestResult) {
  return (
    result.deterministic &&
    !result.errors &&
    result.status === 'pass' &&
    result.checks.length > 0 &&
    result.checks.every((c) => c.passed === true)
  )
}
/** Retain the smallest successful collision radius. Never relax assertions, change code or
 * feed the held-out outcome back into the candidate search. Only explicit Apply edits the draft. */
export async function tuneRange(
  object: GameSceneObject,
  raw: string,
  probe: Probe,
  onRound: (round: GameTrial) => void,
  signal: AbortSignal
) {
  const plan = scenario(raw)
  if (!plan) throw new Error('GAME_SCENARIO_INVALID')
  const validation = { ...plan, seed: plan.seed.slice(0, 68) + '-validation' }
  const test = async (range: number, check = plan) => {
    signal.throwIfAborted()
    const result = await probe({ ...object, range }, structuredClone(check))
    signal.throwIfAborted()
    if (
      !result ||
      !result.deterministic ||
      result.seed !== check.seed ||
      result.status === 'manual'
    )
      throw new Error('GAME_UNVERIFIED')
    return result
  }
  const start = object.range
  const baseline: GameTrial = {
    range: start,
    train: await test(start),
    heldOut: await test(start, validation)
  }
  onRound(baseline)
  const already = passed(baseline.train)
  const unit = Math.max(0.01, object.size / 12)
  let candidate: GameTrial | undefined
  let low = already ? 0 : start
  let high = already ? start : Math.min(10000, Math.max(start * 2, start + object.size * 2))
  // Bisect the feasible interval. Reject a regression even if the initial scene passed.
  for (let i = 0; i < 5 && high - low >= unit; i++) {
    const range = Number((!already && i === 0 ? high : (low + high) / 2).toFixed(3))
    const result: GameTrial = { range, train: await test(range) }
    onRound(result)
    if (passed(result.train)) {
      candidate = result
      high = range
    } else low = range
  }
  if (!candidate) return
  const reviewed = { ...candidate, heldOut: await test(candidate.range, validation) }
  onRound(reviewed)
  if (!passed(reviewed.heldOut)) return
  if (already && reviewed.range >= start) return
  return reviewed
}
