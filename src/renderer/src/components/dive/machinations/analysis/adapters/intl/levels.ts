import type { LevelPresentation } from '../levels'
import { intlLevelText as text } from '@renderer/i18n/locales/intlLevel'

export const intlLevelsPresentation: LevelPresentation = {
  kind: 'part',
  labels: {
    trial: (lang) => text('trial', lang),
    scope: (lang) => text('scope', lang),
    rate: (lang) => text('rate', lang),
    record: (lang) => text('record', lang),
    rounds: (lang) => text('rounds', lang),
    limit: (lang) => text('limit', lang),
    victory: (lang) => text('victory', lang)
  },
  metrics: [
    {
      key: 'contacts',
      label: (lang) => text('snapshot', lang),
      read: (level) => (level.trial?.kind === 'part' ? level.trial.contacts : undefined),
      estimated: true
    }
  ],
  columns: [
    { key: 'expected', label: (lang) => text('expected', lang), read: (r) => r.expectedDamage },
    { key: 'contacts', label: (lang) => text('contacts', lang), read: (r) => r.contacts }
  ],
  detail: (level, lang) =>
    level.trial?.kind === 'part' ? text('detail', lang) + ' · ' + level.trial.property : '',
  target: (level, lang) =>
    level.trial?.kind === 'part' ? text('target', lang) + ' ' + level.trial.property : ''
}
