import type { Component } from 'vue'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import type { DraftCard } from '@shared/gameAssets/draft/types'
import type { DraftEffectStyle } from '@renderer/i18n/locales/draft'
import { intlDraftPresentation } from './intl/draft'

export interface DraftPresentation extends DraftEffectStyle {
  battle?: Component
  preferredTag?: string
  equipment?: (id: string) => boolean
  scope?: (lang: Lang) => string
  metric?: (lang: Lang) => string
  metricNote?: (lang: Lang) => string
  partial?: (lang: Lang) => string
  character?: (lang: Lang) => string
  requires?: (lang: Lang) => string
  details?: (card: DraftCard, lang: Lang) => string
}

const generic: DraftPresentation = { label: (key) => key }
const presentations = new Map<string, DraftPresentation>([['intl', intlDraftPresentation]])
export const draftPresentation = (mode?: string) => presentations.get(mode ?? '') ?? generic
