import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  trial: ['末波部位击破试算', 'Final-wave part trial'],
  scope: [
    '仅估算末波一个部位的击破率，不能代表整关通关率。',
    'The target is one part of the final wave. This trial cannot predict the level clear rate.'
  ],
  rate: ['击破率', 'Destruction rate'],
  record: ['击破 / 未击破', 'Destroyed / Failed'],
  rounds: ['平均发数', 'Mean shots'],
  limit: ['发数上限', 'Shot cap'],
  victory: ['击破条件', 'Destruction condition'],
  expected: ['常态期望伤害', 'Expected damage'],
  contacts: ['预计发数', 'Est. shots'],
  target: ['部位', 'Part'],
  detail: ['末波代表部位', 'Final wave · one part'],
  snapshot: ['预计击破发数 · 快照', 'Contacts · snapshot']
} as const
export const intlLevelText = (key: keyof typeof labels, lang: Lang) =>
  labels[key][lang === 'zh' ? 0 : 1]
