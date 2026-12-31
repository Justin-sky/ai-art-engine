import type { BuildDocument } from '../build/types'
import type { EconomyPlan } from '../economy/model'
import type { NumericalDocument } from '../simulation/types'
import type { LevelSet } from '../levels/types'

export const genres = [
  'idle',
  'turn',
  'card',
  'autochess',
  'rogue',
  'mmo',
  'action',
  'tower',
  'strategy',
  'management',
  'moba',
  'shooter',
  'rts',
  'survival',
  'fighter',
  'racing',
  'rhythm',
  'story',
  'puzzle',
  'sports',
  'sandbox',
  'general'
] as const
export type Genre = (typeof genres)[number]
export type Lang = 'zh' | 'en'
export type WorldKind = 'battle' | 'race' | 'rhythm' | 'economy' | 'story' | 'cards'
export interface Recognition {
  title: string
  genres: Genre[]
  source: 'catalog' | 'keywords' | 'unknown' | 'manual' | 'model'
  mechanics: string[]
  reason: string
}
export interface AnalysisModels {
  levels?: LevelSet
  numerical: NumericalDocument
  build?: BuildDocument
  economy: EconomyPlan
  worldKind: WorldKind
  /** Keys from evaluated numerical inputs/formulas mapped into each world's parameters. */
  bindings: Record<string, string>
}
