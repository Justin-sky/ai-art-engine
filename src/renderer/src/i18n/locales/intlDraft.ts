import type { Lang } from '@shared/gameAssets/analysis/contract'

const strings = {
  fighter: ['机体限制', 'Fighter'],
  emitter: ['发射口', 'Emitter'],
  special: ['特殊效果未计入全局属性', 'Special effects excluded from global stats'],
  scope: [
    '按等级模拟选卡，刷新次数和费用为试算假设。仅累加已识别的效果。',
    'Drafts are by level. Refresh cost and limits are assumptions. Only known effects are accumulated.'
  ],
  part: ['末波部位击破', 'Final part destroyed'],
  partNote: [
    '每局用已知的全局加成试算一次末波代表部位。固定基础面板，不含特殊武器、充能、局内等级成长和前序战斗。击破率不能代表整关通关率。',
    'One final-wave part attempt per run with known global buffs. Base stats are fixed. Special weapons, charge, level growth and earlier waves are omitted. This is not a clear rate.'
  ],
  main: ['主技能', 'Primary'],
  sub: ['副技能', 'Secondary'],
  atk: ['攻击', 'Attack'],
  atkP: ['攻击加成', 'Attack bonus'],
  hpP: ['生命加成', 'HP bonus'],
  crit: ['暴击率', 'Crit chance'],
  critDmg: ['暴击伤害', 'Crit damage'],
  dmgRed: ['减伤', 'Damage reduction'],
  power: ['能量道具 16', 'Energy item 16']
} as const

export const intlDraftText = (key: keyof typeof strings, lang: Lang) =>
  strings[key][lang === 'zh' ? 0 : 1]
