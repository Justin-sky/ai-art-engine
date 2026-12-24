import type { GameFeedback, GamePlaytestPlan } from './gameRuntime'
import type { GameCandidate, GameCandidateResult } from './gameCandidate'
import type { GameRole } from './gameStudio'
import type { GameWorkspaceJobInput } from './gameWorkspace'

export type GameBinding = {
  projectRelativeDir: string
  feedbackId?: string
  candidateId?: string
  /** The user's one-turn goal without machine context. */
  objective: string
}
export type GameBase = Pick<GameWorkspaceJobInput, 'workspace' | 'projectRelativeDir'>
export type GameDeskInput = GameBase &
  (
    | { action: 'status' }
    | { action: 'remember'; text: string; revision: string }
    | { action: 'feedback'; feedback: GameFeedback }
    | { action: 'preview' | 'accept' | 'discard'; candidateId: string; revision: string }
  )
export type GameMilestoneEvent =
  | 'goal'
  | 'observed'
  | 'test'
  | 'failed'
  | 'review'
  | 'accepted'
  | 'discarded'
  | 'blocked'
  | 'lesson'
export type GameJournalEntry = {
  at: string
  kind: GameMilestoneEvent
  text: string
  version?: string
}
export interface GameRecall {
  revision: string
  decisions: string
  events: GameJournalEntry[]
}
export interface GameDeskResult extends GameCandidateResult {
  memory: GameRecall
  feedbackId?: string
  working: boolean
  canAccept: boolean
  assetError?: string
}
export type GamePlayCommand = {
  mode: 'observe' | 'play' | 'test'
  plan?: GamePlaytestPlan
  versionId?: string
}
const editIntent =
  /(?:修复|处理|调整|重做|优化|改为|修改|改成|增加|添加|加入|制作|开发|接入|完善|实现|新增|升级|更换|移除|删除|继续|做一|做个|换成|做出|设计一款|改下|重构|漏怪|太慢|太快|太难|太弱|不对|不动|卡住|没反应|报错|这里)|\b(add|fix|tune|implement|improve|adjust|change|make|create|build|continue|replace|remove|upgrade|develop|update|redesign|refactor)\b/iu // cjk-ok
const advice =
  /^(?:怎么|为什么|如何|能否|是否|分析|检查|讲解|解释|看看|请问|评估|介绍|给我个|what|why|how|explain|review|inspect|can you tell)|(?:先别改|不要改代码|只读|只分析|先不改|只要方案|[?？]$)/iu // cjk-ok
const otherTask =
  /^\[Game Studio · (artist|designer|tester|producer)\]|^(?:画一|生图|导出|制作画布|打包|发布|生成(?!.*(?:游戏|玩法|关卡|原型))|generate (an? )?(image|sprite|sound|asset)|export|publish)/iu // cjk-ok
const makeGame = /生成.*(?:游戏|玩法|关卡|原型)|\bgenerate (?:a |an )?.*(?:game|level|prototype)/iu // cjk-ok
/** Chat questions and studio asset generation stay on the full tool-capable path. */
export function gameDevelopmentIntent(text: string, feedback = false) {
  const input = text.trim()
  if (!input || input.startsWith('/') || advice.test(input) || otherTask.test(input)) return false
  return (
    feedback ||
    editIntent.test(input) ||
    makeGame.test(input) ||
    /^\[Game Studio · (programmer|economist)\]/m.test(input)
  )
}
const economy = /数值|平衡|难度|掉落|伤害|金币|经济|射程|balance|economy|difficulty|damage/i // cjk-ok
const visuals = /贴图|美术|场景|画面|特效|视觉|音效|界面|texture|visual|animation|sprite|\bUI\b/i // cjk-ok
const mechanics = /关卡|玩法|手感|原型|机制|游戏设计|level|mechanic|gameplay/i // cjk-ok
const regression = /错误|复现|不对|崩溃|漏怪|修复|bug|crash|fix|regression/i // cjk-ok
export function rolesForGameGoal(goal: string): GameRole[] {
  const priorities: GameRole[] = []
  if (regression.test(goal)) priorities.push('tester')
  if (economy.test(goal)) priorities.push('economist')
  if (visuals.test(goal)) priorities.push('artist')
  if (mechanics.test(goal)) priorities.push('designer')
  return [
    ...new Set<GameRole>([
      'programmer',
      ...priorities,
      'tester',
      'designer',
      'producer',
      'economist',
      'artist'
    ])
  ]
}
export function activeDraft(c?: GameCandidate) {
  return !!c && c.status !== 'accepted' && c.status !== 'discarded'
}
export function gameContextForAgent(memory: GameRecall) {
  return {
    decisions: memory.decisions.slice(0, 3000),
    history: memory.events.slice(0, 8).map((e) => ({ ...e, text: e.text.slice(0, 520) }))
  }
}
