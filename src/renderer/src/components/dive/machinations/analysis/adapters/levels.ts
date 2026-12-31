import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { Level } from '@shared/gameAssets/levels/types'
import type { LevelTrial } from '@shared/gameAssets/levels/trials'
import type { LevelTrialText } from '@renderer/i18n/locales/levelTrial'
import { levelText } from '@renderer/i18n/locales/levels'
import { intlLevelsPresentation } from './intl/levels'

interface Metric<T> {
  key: string
  label: (lang: Lang) => string
  read: (item: T) => number | undefined
  estimated?: boolean
}
export interface LevelPresentation {
  kind: string
  labels: Partial<Record<LevelTrialText, (lang: Lang) => string>>
  metrics: Metric<Level>[]
  columns: Metric<LevelTrial>[]
  detail: (level: Level, lang: Lang) => string
  target: (level: Level, lang: Lang) => string
}

const presentations: LevelPresentation[] = [intlLevelsPresentation]
export const levelPresentation = (level: Level) =>
  presentations.find((p) => p.kind === level.trial?.kind)

const common = ['power', 'hp', 'attack', 'defense', 'threshold', 'waveCount', 'unlock'] as const
export const levelMetrics: Metric<Level>[] = [
  ...common.map((key) => ({
    key,
    label: (lang: Lang) => levelText(key, lang),
    read: (level: Level) => level[key]
  })),
  ...presentations.flatMap((p) => p.metrics)
]
