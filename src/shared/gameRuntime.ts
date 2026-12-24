/** Scene metadata is untrusted both from the sandbox and from project files.
 * Keep this format declarative: no URLs, asset paths, scripts, commands or HTML. */
export interface GameSceneObject {
  id: string
  label: string
  x: number
  y: number
  z?: number
  size: number
  range: number
  color: string
  texture?: string
}
export interface GameScene {
  objects: GameSceneObject[]
}

export const MAX_GAME_TEXTURE_BYTES = 256 * 1024
const MAX_GAME_TEXTURE_CHARS = Math.ceil(MAX_GAME_TEXTURE_BYTES / 3) * 4 + 32

function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function validGameObjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(value)
}

export function normalizeGameObject(value: unknown): GameSceneObject | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { id, label, x, y, z, size, range, color, texture } = value as Record<string, unknown>
  if (
    !validGameObjectId(id) ||
    typeof label !== 'string' ||
    !label.trim() ||
    label.length > 80 ||
    !finite(x, -100000, 100000) ||
    !finite(y, -100000, 100000) ||
    (z !== undefined && !finite(z, -100000, 100000)) ||
    !finite(size, 0.01, 10000) ||
    !finite(range, 0, 10000) ||
    typeof color !== 'string' ||
    !/^#[\da-f]{6}$/i.test(color)
  )
    return null
  if (
    texture !== undefined &&
    (typeof texture !== 'string' ||
      texture.length > MAX_GAME_TEXTURE_CHARS ||
      !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(texture))
  )
    return null
  return {
    id,
    label,
    x,
    y,
    ...(z !== undefined ? { z } : {}),
    size,
    range,
    color,
    ...(texture ? { texture } : {})
  }
}

export function normalizeGameScene(value: unknown): GameScene | null {
  if (!value || typeof value !== 'object') return null
  const raw = (value as Record<string, unknown>).objects
  if (!Array.isArray(raw) || !raw.length || raw.length > 128) return null
  const ids = new Set<string>()
  const objects: GameSceneObject[] = []
  let bytes = 0
  for (const item of raw) {
    const object = normalizeGameObject(item)
    if (!object || ids.has(object.id)) return null
    bytes += object.texture?.length ?? 0
    if (bytes > 2 * 1024 * 1024) return null
    ids.add(object.id)
    objects.push(object)
  }
  return { objects }
}

export interface GamePoint {
  x: number
  y: number
}
export interface GameInputStep {
  code: string
  frames: number
  held?: string[]
  pointer?: GamePoint & { kind: 'mouse' | 'touch' | 'pen'; down: boolean }
}
export interface GameRecording {
  seed: string
  steps: GameInputStep[]
  frames: number
  after: string
  truncated: boolean
}
export interface GameFeedback {
  title: string
  state: string
  logs: string[]
  debug: boolean
  editing: boolean
  selected?: string
  point?: GamePoint
  object?: Omit<GameSceneObject, 'texture'>
  fps?: number
  image?: string
  recording?: GameRecording
}
export function normalizeGamePoint(value: unknown): GamePoint | null {
  if (!value || typeof value !== 'object') return null
  const { x, y } = value as GamePoint
  return finite(x, 0, 1) && finite(y, 0, 1) ? { x, y } : null
}
const key = (value: unknown): value is string =>
  typeof value === 'string' && /^(Arrow(?:Left|Up|Right|Down)|Space|Enter|Key[A-Z])$/.test(value)
export function requiresGameInputV2(steps: GameInputStep[]): boolean {
  return steps.some((s) => s.code === 'Restart' || !!s.held?.length || !!s.pointer)
}
export function normalizeGameRecording(value: unknown): GameRecording | null {
  if (!value || typeof value !== 'object') return null
  const { seed, steps, after, truncated, frames } = value as GameRecording
  if (
    typeof seed !== 'string' ||
    !Array.isArray(steps) ||
    typeof after !== 'string' ||
    after.length > 800 ||
    typeof truncated !== 'boolean'
  )
    return null
  const plan = normalizeGamePlaytestPlan({ seed, steps })
  if (!plan || plan.steps.reduce((n, s) => n + s.frames, 0) !== frames) return null
  return { seed, steps: plan.steps, frames, after, truncated }
}
export interface GameAssertion {
  path: string
  op: 'eq' | 'gte' | 'lte' | 'changed'
  value?: string | number | boolean
}
export interface GamePlaytestPlan {
  seed?: string
  steps?: GameInputStep[]
  assertions?: GameAssertion[]
}
export interface GamePlaytestResult {
  seed: string
  steps: GameInputStep[]
  before: string
  after: string
  changed: boolean | null
  errors: number
  fps?: number
  checks: { name: string; passed: boolean | null }[]
  status: 'pass' | 'fail' | 'manual'
  deterministic: boolean
}

export function normalizeGamePlaytestPlan(
  plan: GamePlaytestPlan = {}
): Required<GamePlaytestPlan> | null {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return null
  const seed = plan.seed ?? 'seed-1'
  const steps = plan.steps ?? [{ code: 'ArrowRight', frames: 48 }]
  const assertions = plan.assertions ?? []
  if (
    typeof seed !== 'string' ||
    !seed.trim() ||
    seed.length > 80 ||
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > 1800 ||
    !Array.isArray(assertions) ||
    assertions.length > 32
  )
    return null
  let total = 0
  for (const step of steps) {
    if (
      !step ||
      typeof step.code !== 'string' ||
      (!key(step.code) && step.code !== 'Wait' && step.code !== 'Restart') ||
      (step.held !== undefined &&
        (!Array.isArray(step.held) || step.held.length > 8 || !step.held.every(key))) ||
      (step.pointer !== undefined &&
        (!normalizeGamePoint(step.pointer) ||
          typeof step.pointer.down !== 'boolean' ||
          !['mouse', 'pen', 'touch'].includes(step.pointer.kind))) ||
      !Number.isInteger(step.frames) ||
      step.frames < 1 ||
      step.frames > 600
    )
      return null
    total += step.frames
  }
  if (total > 1800) return null
  for (const rule of assertions) {
    if (
      !rule ||
      typeof rule.path !== 'string' ||
      rule.path.length > 100 ||
      !/^[a-z0-9_-]+(?:\.[a-z0-9_-]+){0,7}$/i.test(rule.path) ||
      !['changed', 'eq', 'gte', 'lte'].includes(rule.op)
    )
      return null
    if (
      rule.op !== 'changed' &&
      !Number.isFinite(rule.value) &&
      !(
        rule.op === 'eq' &&
        (typeof rule.value === 'boolean' ||
          (typeof rule.value === 'string' && rule.value.length < 100))
      )
    )
      return null
  }
  return {
    seed,
    steps: steps.map(({ code, frames, held, pointer }) => ({
      code,
      frames,
      ...(held?.length ? { held: [...new Set(held)] } : {}),
      ...(pointer
        ? { pointer: { x: pointer.x, y: pointer.y, down: pointer.down, kind: pointer.kind } }
        : {})
    })),
    assertions: assertions.map(({ path, op, value }) => ({
      path,
      op,
      ...(op !== 'changed' ? { value } : {})
    }))
  }
}

function snapshot(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
function field(value: unknown, path: string): number | boolean | string | undefined {
  for (const key of path.split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return
    value = (value as Record<string, unknown>)[key]
  }
  if (
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value
  return undefined
}

/** Evaluate against the plan the host issued, never a success flag from a game.
 * Generic browser input and changes to a thumbnail are observations, not proof of a win. */
export function evaluateGamePlaytest(
  plan: Required<GamePlaytestPlan>,
  sample: Pick<
    GamePlaytestResult,
    'before' | 'after' | 'errors' | 'changed' | 'deterministic' | 'fps'
  >
): GamePlaytestResult {
  const before = snapshot(sample.before)
  const after = snapshot(sample.after)
  // The browser fallback sends a short fixed input sequence in wall-clock time.
  // Never report a custom plan's prompt, seed or assertions as actually executed.
  const rules = sample.deterministic ? [...plan.assertions] : []
  const { steps, seed } = plan
  const checks: GamePlaytestResult['checks'] = []
  if (sample.deterministic) {
    checks.push({
      name: 'seed',
      passed: field(before, 'seed') === seed && field(after, 'seed') === seed
    })
    const frames = steps.reduce((total, s) => (s.code === 'Restart' ? 0 : total) + s.frames, 0)
    checks.push({
      name: 'frame = ' + frames,
      passed: field(before, 'frame') === 0 && field(after, 'frame') === frames
    })
    if (
      !rules.length &&
      !requiresGameInputV2(steps) &&
      steps.length === 1 &&
      steps[0].code === 'ArrowRight' &&
      steps[0].frames === 48
    ) {
      rules.push(
        {
          path: field(before, 'player.x') === undefined ? 'position.0' : 'player.x',
          op: 'changed'
        },
        { path: 'score', op: 'gte', value: 1 }
      )
    }
  }
  for (const { path, op, value } of rules) {
    const current = field(after, path)
    const previous = field(before, path)
    const name =
      path +
      ' ' +
      { eq: '=', gte: '≥', lte: '≤', changed: 'Δ' }[op] +
      (op === 'changed' ? '' : ' ' + String(value))
    let passed: boolean | null = null
    if (current !== undefined) {
      if (op === 'eq') passed = current === value
      else if (op === 'changed') passed = previous === undefined ? null : previous !== current
      else if (typeof current === 'number' && typeof value === 'number')
        passed = op === 'gte' ? current >= value : current <= value
    }
    checks.push({ name, passed })
  }
  const status =
    sample.errors || checks.some((c) => c.passed === false)
      ? 'fail'
      : !sample.deterministic || !rules.length || checks.some((c) => c.passed === null)
        ? 'manual'
        : 'pass'
  return {
    ...sample,
    seed: sample.deterministic ? seed : '',
    steps: sample.deterministic ? steps : [],
    checks,
    status
  }
}
