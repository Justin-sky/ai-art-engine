import type { DraftPresentation } from '../draft'
import { draftText } from '@renderer/i18n/locales/draft'
import { intlDraftText } from '@renderer/i18n/locales/intlDraft'
import DraftBattle from './DraftBattle.vue'

const labels = ['main', 'sub', 'atk', 'atkP', 'hpP', 'crit', 'critDmg', 'dmgRed', 'power'] as const
export const intlDraftPresentation: DraftPresentation = {
  battle: DraftBattle,
  preferredTag: 'atkP',
  equipment: (id) => /^e\d+$/.test(id),
  percentages: ['atkP', 'hpP', 'crit', 'critDmg', 'dmgRed'],
  label(key, lang) {
    if (key.startsWith('kind ')) return draftText('kinds', lang) + key.slice(4)
    const id = labels.find((id) => key === id)
    return id ? intlDraftText(id, lang) : key
  },
  scope: (lang) => intlDraftText('scope', lang),
  metric: (lang) => intlDraftText('part', lang),
  metricNote: (lang) => intlDraftText('partNote', lang),
  partial: (lang) => intlDraftText('special', lang),
  character: (lang) => intlDraftText('fighter', lang),
  requires: (lang) => intlDraftText('emitter', lang),
  details(card, lang) {
    if (!card.kind) return ''
    const lines = [draftText('kinds', lang) + ' ' + card.kind]
    if (card.need?.length) lines.push(intlDraftText('emitter', lang) + ' ' + card.need.join(' / '))
    if (card.unlock?.length) lines.push(draftText('unlock', lang) + ' ' + card.unlock.join(' / '))
    return lines.join(' · ')
  }
}
