import type { WorldKind } from './contract'

export interface WorldPoint {
  x: number
  y: number
}
export interface WorldWall extends WorldPoint {
  width: number
  height: number
}
export interface WorldUnit extends WorldPoint {
  id: string
  name: string
  team: string
  hp: number
  armor: number
  damage: number
  speed: number
  radius: number
  range: number
  accuracy: number
  period: number
  projectileSpeed: number
  ai: 'nearest' | 'weakest' | 'strongest' | 'random'
  skills: string[]
}
export interface WorldBuff {
  stat: 'damage' | 'armor' | 'speed' | 'accuracy' | 'stun' | 'regen' | 'burn'
  duration: number
  stacks: number
}
export interface WorldSkill {
  id: string
  name: string
  trigger: 'start' | 'tick' | 'hit' | 'hurt' | 'kill' | 'death'
  target: 'self' | 'enemy' | 'ally' | 'source'
  cooldown: number
  range: number
  chance: number
  effect: 'damage' | 'heal' | 'buff'
  amount: number
  projectileSpeed?: number
  buff?: WorldBuff
}
export interface WorldChoice {
  id: string
  to: string
  failure: string
  minTrust: number
  cost: number
  /** Success when skill + randomInt(0..99) >= difficulty. */
  difficulty: number
  trust: number
  reward: number
}
export interface WorldNode {
  id: string
  name: string
  choices: WorldChoice[]
  /** A terminal node with a positive result completes the objective. */
  result?: number
}
export interface WorldCard {
  id: string
  name: string
  cost: number
  /** Damage as a percentage of the attack parameter, plus flat recovery and block. */
  power: number
  heal: number
  block: number
}
export interface WorldConfig {
  kind: WorldKind
  ticks: number
  width: number
  height: number
  units: WorldUnit[]
  walls: WorldWall[]
  skills: WorldSkill[]
  params: Record<string, number>
  race?: { length: number; bends: { at: number; limit: number }[] }
  rhythm?: { lanes: number; notes: { tick: number; lane: number }[] }
  economy?: {
    demand: number[]
    lead: number
    upkeep: number
    capacity: number
    /** Optional per-tick delivery of external resources, in the same units as capital. */
    grants?: number[]
  }
  story?: { start: string; nodes: WorldNode[] }
  cards?: { handLimit: number; deck: WorldCard[] }
}
export interface WorldEvent extends Partial<WorldPoint> {
  tick: number
  type: string
  label: string
  actor: string
  target?: string
  source?: string
  amount?: number
}
export interface WorldState extends WorldPoint {
  id: string
  hp: number
  maxHp: number
  score: number
  target?: string
  statuses: string[]
  cooldowns: Record<string, number>
  path: WorldPoint[]
}
export interface WorldShot extends WorldPoint {
  id: string
  actor: string
}
export interface WorldFrame {
  tick: number
  units: WorldState[]
  shots: WorldShot[]
}
export interface WorldResult {
  kind: WorldKind
  seed: number
  ticks: number
  metrics: Record<string, number>
  events: WorldEvent[]
  frames: WorldFrame[]
  /** Aggregates remain complete even when only the first events fit in the log. */
  byUnit: Record<string, Record<string, number>>
  bySource: Record<string, Record<string, number>>
  eventCount: number
  truncated: boolean
}
