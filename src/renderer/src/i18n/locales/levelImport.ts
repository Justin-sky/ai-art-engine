import type { Lang } from '@shared/gameAssets/analysis/contract'

const labels = {
  title: ['导入关卡', 'Import levels'],
  source: ['项目中的数据表', 'Project table'],
  choose: ['选择一张表', 'Choose a table'],
  file: ['打开 JSON / CSV / TSV', 'Open JSON / CSV / TSV'],
  input: [
    '每行一关，至少映射关卡 ID。完整关卡文件可直接导入，支持 levels@1。',
    'Map one row per level with a required level ID. Complete levels@1 files can be imported directly.'
  ],
  table: ['数值表', 'Numbers'],
  design: ['策划表', 'Design'],
  config: ['客户端', 'Config'],
  repo: ['仓库', 'Repository'],
  rows: ['关', 'levels'],
  mapping: ['字段映射', 'Column mapping'],
  unmapped: ['不导入', 'Skip'],
  advanced: ['更多字段', 'More fields'],
  reset: ['恢复自动映射', 'Restore suggested mapping'],
  lists: [
    '前置关卡、奖励和事件 ID 可用 | 分隔。网格每行也用 | 分隔，S 起点、E 终点、# 障碍、. 通路。',
    'Separate prerequisites, rewards, event IDs or grid rows with |. Grid symbols are S start, E exit, # obstacle and . path.'
  ],
  zero: ['前置 ID 为 0 表示无前置', 'Treat prerequisite 0 as no prerequisite'],
  preview: ['预览', 'Preview'],
  apply: ['使用这组关卡', 'Use these levels'],
  cancel: ['取消', 'Cancel'],
  loading: ['正在读取数据…', 'Reading data…'],
  limit: ['文件不能超过 64 MiB', 'Files may not exceed 64 MiB'],
  error: ['请检查数据或调整映射', 'Check the data or adjust the mapping'],
  needId: ['请选择关卡 ID 列', 'Choose a level ID column'],
  id: ['关卡 ID', 'Level ID'],
  name: ['名称', 'Name'],
  chapter: ['章节', 'Chapter'],
  kind: ['类型', 'Type'],
  requires: ['前置关卡', 'Prerequisites'],
  goal: ['目标', 'Goal'],
  unlock: ['解锁等级', 'Unlock level'],
  power: ['推荐战力', 'Recommended power'],
  cost: ['入场消耗', 'Entry cost'],
  rewards: ['奖励', 'Rewards'],
  hp: ['敌方生命', 'Enemy HP'],
  attack: ['攻击', 'Attack'],
  defense: ['防御', 'Defense'],
  threshold: ['战力阈值', 'Power threshold'],
  waveCount: ['波次数', 'Wave count'],
  events: ['事件或波次 ID 列表', 'Event or wave IDs'],
  map: ['地图网格', 'Map grid']
} as const
export type LevelImportText = keyof typeof labels
export const levelImportText = (key: LevelImportText, lang: Lang) =>
  labels[key][lang === 'zh' ? 0 : 1]
