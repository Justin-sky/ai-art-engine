// INTL battle_buff.activeProbExp contains 17 distinct forms for 30007,
// 30014, 30016, 30024 and 30025. Only these exact table entries are data.
// No configuration text is interpreted as code or as a general expression.
type Series = 'elec' | 'ref' | 'burn'
type Rule = { series: Series; multiplier: number; cap: number }
const allowed = new Map<string, Rule>()
function register(series: Series, multiplier: string, cap: string) {
  allowed.set(`clamp(Method_${series}Up_${series}Down*${multiplier},0,${cap})`, {
    series,
    multiplier: Number(multiplier),
    cap: Number(cap)
  })
}
register('burn', '1', '1.00')
register('burn', '0.8', '0.8')
register('elec', '1.0', '1.0')
register('elec', '0.8', '0.8')
const guardianRates = [
  '0.3',
  '0.3',
  '0.3',
  '0.3',
  '0.3',
  '0.3',
  '0.35',
  '0.35',
  '0.4',
  '0.4',
  '0.45',
  '0.5',
  '0.5'
]
guardianRates.forEach((rate, i) => register('ref', rate, ((15 + 3 * i) / 100).toFixed(2)))

export function isChanceExpression(expression: unknown): expression is string {
  return typeof expression === 'string' && allowed.has(expression)
}

// BattleBuff.Get{Elec,Ref,Burn}DiffOfTwoSides and CalcActiveProb subtract
// float attributes, evaluate ExpressionDouble, then cast the result to float.
// null means GetSkillAttackTarget returned no entity. An empty object models
// an existing PvE target without resistance modifiers.
export function calcChance(
  series: Record<string, number>,
  expression: string,
  enemy: Record<string, number> | null = {}
) {
  const rule = allowed.get(expression)
  if (!rule) throw new Error('Unsupported INTL activeProbExp')
  if (enemy === null) return 0
  const f = Math.fround
  const up = f(series[rule.series + 'Up#fleet'] ?? 0)
  const down = f(enemy[rule.series + 'Down'] ?? 0)
  const difference = f(up - down)
  if (!Number.isFinite(difference)) throw new Error('Invalid INTL fleet series')
  return f(Math.min(rule.cap, Math.max(0, difference * rule.multiplier)))
}

// BattleBuff.AddStack uses Random.Range(int, int) and rejects only rolls
// strictly greater than activeProb * 100. Even a zero threshold admits roll 0.
export function rollChance(chance: number, rng: () => number) {
  if (!Number.isFinite(chance) || chance < 0 || chance > 1)
    throw new Error('Invalid INTL buff probability')
  const f = Math.fround
  const probability = f(chance)
  if (Math.abs(f(probability - 1)) <= f(0.0001)) return true
  const sample = rng()
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1)
    throw new Error('Invalid INTL buff sample')
  return Math.floor(sample * 100) <= f(probability * 100)
}
