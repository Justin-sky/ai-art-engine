import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  peak: ['定位敌弹最多的画面', 'Jump to peak enemy fire'],
  replay: ['单局回放', 'Battle replay'],
  noFrames: [
    '此波没有录制帧，仅展示结算记录。',
    'No frames for this wave. Only the results are available.'
  ],
  choices: ['本波选卡', 'Wave choices'],
  upgrade: ['升级选卡', 'Level-up'],
  surprise: ['惊喜奖励 · 二选一', 'Surprise · Pick 1 of 2'],
  capped: ['奖励前已领满', 'At limit before this reward'],
  sharedLimit: [
    '升级和惊喜共用领取上限。点击卡片回到领满时的波次。',
    'Level-ups and surprises share limits. Select a card to see when it reached its limit.'
  ],
  emptyReward: ['没有可领取的候选卡，本次不发卡。', 'No eligible cards. No reward granted.'],
  noChoices: ['此波没有触发选卡。', 'No choice was triggered in this wave.'],
  played: ['模型已应用', 'Applied in model'],
  missed: ['未应用', 'Not applied'],
  weapon: ['武器效果', 'Weapon effect'],
  total: ['全局', 'Entire run'],
  summary: ['本波结算', 'Wave result'],
  complete: ['已过波', 'Cleared'],
  hpAfter: ['结算生命', 'End HP'],
  hits: ['受击次数', 'Hits taken'],
  hitNote: [
    '穿透和爆炸可能使命中次数多于发射次数。',
    'Piercing and explosions can register multiple hits per shot.'
  ],
  sample: ['弹幕按记录帧抽样显示。', 'Projectiles are sampled from recorded frames.'],
  targets: ['敌方部位', 'Enemy parts'],
  shots: ['我方弹', 'Friendly shots'],
  time: ['回放进度', 'Playback position'],
  previous: ['上一波', 'Previous wave'],
  next: ['下一波', 'Next wave']
} as const
export type DraftReplayText = keyof typeof labels
export const replayText = (key: DraftReplayText, lang: Lang) => labels[key][lang === 'zh' ? 0 : 1]
