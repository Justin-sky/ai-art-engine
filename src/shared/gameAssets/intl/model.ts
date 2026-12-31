import { validateIntlAccount, type IntlAccountData } from './account'
import { validateGround, type IntlGround } from './ground'
import { ensure } from '../simulation/numeric'
import { validateIntlWeapons, type IntlWeapons } from './weapons'
import { validateIntlCampaign, type IntlCampaign } from './waves'
import { validateProgression, type Progression, type SkillPolicy } from './progression'

export interface BattleSettings {
  fighterStar?: number
  revive?: boolean
  stage: number
  start: number
  policy: SkillPolicy
  pilot: 'fixed' | 'track' | 'weave'
  speed: number
  radius: number
  aim: number
  limit: number
  manual: boolean
  enhanced: boolean
}
export const defaults: BattleSettings = {
  fighterStar: 0,
  revive: false,
  stage: 10001,
  start: 1,
  policy: 'priority',
  pilot: 'weave',
  speed: 4.5,
  radius: 0.045,
  aim: 0.86,
  limit: 120,
  manual: true,
  enhanced: true
}
export type IntlData = {
  schema: 'intl@1'
  campaign: IntlCampaign
  weapons: IntlWeapons
  rules: Progression
  account?: IntlAccountData
  ground?: IntlGround
  settings: BattleSettings
}
export function checkSettings(d: IntlData, s: BattleSettings) {
  const stage = d.campaign.stages.find((x) => x.id === s.stage)
  ensure(
    stage && Number.isInteger(s.start) && s.start >= 1 && s.start <= stage.waves.length,
    'Unknown campaign wave'
  )
  ensure(
    (s.revive === undefined || typeof s.revive === 'boolean') &&
      Number.isInteger(s.fighterStar ?? 0) &&
      (s.fighterStar ?? 0) >= 0 &&
      (s.fighterStar ?? 0) <= 20 &&
      ['fixed', 'track', 'weave'].includes(s.pilot) &&
      ['priority', 'random', 'off'].includes(s.policy) &&
      typeof s.manual === 'boolean' &&
      typeof s.enhanced === 'boolean' &&
      [s.speed, s.radius, s.aim, s.limit].every(Number.isFinite) &&
      s.speed >= 0 &&
      s.speed <= 20 &&
      s.radius >= 0 &&
      s.radius <= 0.5 &&
      s.aim >= 0 &&
      s.aim <= 1 &&
      s.limit >= 1 &&
      s.limit <= 300,
    'Invalid simulation settings'
  )
  return stage
}
export function checkIntl(d: IntlData) {
  ensure(d?.schema === 'intl@1', 'Unknown INTL schema')
  validateIntlCampaign(d.campaign)
  validateIntlWeapons(d.weapons)
  if (d.account !== undefined) validateIntlAccount(d.account)
  validateGround(d.ground, d.campaign)
  validateProgression(d.rules)
  for (const stage of d.campaign.stages)
    ensure(
      d.rules.stages[stage.id] && stage.waves.every((w) => d.rules.waveDrops[w.id]),
      'Missing campaign rules'
    )
  checkSettings(d, d.settings)
}
export interface Frame {
  step?: number
  shots?: number
  hits?: number
  damage?: number
  time: number
  wave: number
  hp: number
  max: number
  x: number
  z: number
  power: number
  transformed: boolean
  ultimate: boolean
  targets: number[][]
  items?: number[][]
  bullets: number[][]
  outgoing: number[][]
  trails: number[][]
}
export interface BattleChoice {
  source: 'upgrade' | 'surprise'
  group: string
  random?: true
  level: number
  offer: number[]
  selected: number[]
  refresh: number
  /** Total spent up to this choice. */
  spent: number
  history: number[][]
}
export interface WaveResult {
  id: number
  type: number
  index: number
  group: number[]
  seconds: number
  level: number
  landKills?: number
  burnDamage?: number
  revivals?: number
  kills: number
  parts: number
  hits: number
  taken: number
  output: number
  startHp: number
  hp: number
  max: number
  status: 'clear' | 'dead' | 'limit'
  fallback: boolean
  items: Record<number, number>
  cards: { offer: number[]; selected: number; applied: boolean; weapon?: boolean }[]
  drafts?: BattleChoice[]
  stats?: Record<string, Stats>
  bullets?: number
}
export type Stats = { shots: number; hits: number; critical: number; damage: number }
export type Movement = [time: number, x: number, z: number]
export function checkPath(path: Movement[]) {
  ensure(
    Array.isArray(path) &&
      path.length <= 100000 &&
      path.every(
        (p, i) =>
          Array.isArray(p) &&
          p.length === 3 &&
          p.every(Number.isFinite) &&
          p[0] >= 0 &&
          p[0] <= 50000 &&
          (!i || p[0] > path[i - 1]![0]) &&
          Math.abs(p[1]) <= 12 &&
          Math.abs(p[2]) <= 20
      ),
    'Invalid pilot path'
  )
}
export function position(path: Movement[], time: number) {
  let lo = 0,
    hi = path.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (path[mid]![0] < time) lo = mid + 1
    else hi = mid
  }
  const b = path[lo]!,
    a = path[Math.max(0, lo - 1)]!
  const mix = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (time - a[0]) / (b[0] - a[0])))
  return { x: a[1] + (b[1] - a[1]) * mix, z: a[2] + (b[2] - a[2]) * mix }
}
