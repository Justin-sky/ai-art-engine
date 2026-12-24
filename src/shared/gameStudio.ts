import type { GameScene } from './gameRuntime'
import type { GameWorkspaceJobInput } from './gameWorkspace'

export const productionStages = [
  'pitch',
  'prototype',
  'art',
  'systems',
  'balance',
  'qa',
  'ship'
] as const
export type ProductionStage = (typeof productionStages)[number]
export const gameRoles = [
  'producer',
  'designer',
  'programmer',
  'artist',
  'economist',
  'tester'
] as const
export type GameRole = (typeof gameRoles)[number]
export const rolesByStage: Record<ProductionStage, GameRole> = {
  pitch: 'designer',
  prototype: 'programmer',
  art: 'artist',
  systems: 'programmer',
  balance: 'economist',
  qa: 'tester',
  ship: 'producer'
}
export const roleBriefs: Record<GameRole, string> = {
  producer:
    'Coordinate the milestone, scope, dependencies and delivery. Never publish externally without confirmation.',
  designer:
    'Specify the core loop, player actions, win and loss rules, progression and reproducible acceptance criteria.',
  programmer:
    'Inspect existing source, implement the smallest working change, check inputs and state transitions, then build and test.',
  artist:
    'Map asset IDs to in-game objects. Reuse matching art first. Confirm costs before generating paid assets, then check dimensions and licenses.',
  economist:
    'Check actual game parameters against representative runs. Compare distributions and protect against progression or economy regressions.',
  tester:
    'Reproduce the issue with fixed inputs and seeds. Check win, loss, restart, persistence and regressions. Cite logs and separate manual checks.'
}
export interface GameMilestone {
  stage: ProductionStage
  goal: string
  acceptance: string
  role: GameRole
  done: boolean
}
export interface GameAttachment {
  path: string
  name: string
  type: string
  assetId?: string
  objectId?: string
}
export interface GameEvidence {
  at: string
  build: string
  batch?: string
  scenario: string
  status: 'pass' | 'fail' | 'manual'
  summary: string
  image?: string
}
export interface GamePlan {
  schema: 1
  brief: string
  genre: string
  platform: string
  controls: string
  goal: string
  stages: GameMilestone[]
  resources: GameAttachment[]
  scenario: string
  reviews: GameEvidence[]
}
export const studioPlanFile = 'game-studio.json'
/** Only enum values opt in to domain specialization, never arbitrary text from project files. */
export function gameTeamBrief(objective: string, index: number, total: number) {
  const key = /^\[Game Studio · (producer|designer|programmer|artist|economist|tester)\]$/m.exec(
    objective
  )?.[1] as GameRole | undefined
  if (!key || index < 0 || index >= total) return ''
  if (total === 1) return key + ': ' + roleBriefs[key]
  const roles = [key, ...gameRoles.filter((r) => r !== key)]
  return roles
    .filter((_, i) => i % total === index)
    .map((r) => r + ': ' + roleBriefs[r])
    .join('\n')
}
export function gameTask(task: string, data: string, description: string) {
  const { gameRole } = JSON.parse(data) as { gameRole?: GameRole }
  const body = task.includes(data) ? task : task + '\n\n' + description
  if (!gameRole || !gameRoles.includes(gameRole) || gameTeamBrief(task, 0, 1)) return body
  return body + '\n[Game Studio · ' + gameRole + ']'
}
export const studioSceneFile = 'src/scene.json'
export type GameStudioInput = GameWorkspaceJobInput &
  (
    | { action: 'open' }
    | { action: 'save'; plan: GamePlan; revision: string }
    | { action: 'scene'; scene: GameScene; revision: string }
    | { action: 'texture'; path: string }
  )
export interface GameStudioResponse {
  revision: string
  sceneRevision?: string
  plan?: GamePlan
  texture?: string
}

const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max
const safe = (path: string) =>
  text(path, 1024) &&
  !path.split('/').some((x) => !x || x === '.' || x === '..' || /[\\:\0]/.test(x))
export function validGamePlan(input: unknown): input is GamePlan {
  const p = input as GamePlan
  return (
    p?.schema === 1 &&
    text(p.brief, 5000) &&
    text(p.genre, 100) &&
    text(p.platform, 128) &&
    text(p.controls, 1024) &&
    text(p.goal, 2048) &&
    text(p.scenario, 8192) &&
    Array.isArray(p.stages) &&
    p.stages.length === productionStages.length &&
    p.stages.every(
      (s, i) =>
        s?.stage === productionStages[i] &&
        gameRoles.includes(s.role) &&
        text(s.goal, 512) &&
        text(s.acceptance, 1024) &&
        typeof s.done === 'boolean'
    ) &&
    Array.isArray(p.resources) &&
    p.resources.length <= 128 &&
    p.resources.every(
      (a) =>
        a &&
        safe(a.path) &&
        text(a.name, 256) &&
        text(a.type, 40) &&
        (a.assetId === undefined || text(a.assetId, 160)) &&
        (a.objectId === undefined || text(a.objectId, 128))
    ) &&
    Array.isArray(p.reviews) &&
    p.reviews.length <= 32 &&
    p.reviews.every(
      (r) =>
        r &&
        text(r.at, 48) &&
        text(r.build, 180) &&
        (r.batch === undefined || (text(r.batch, 64) && !!r.batch)) &&
        text(r.scenario, 8192) &&
        ['pass', 'fail', 'manual'].includes(r.status) &&
        text(r.summary, 8192) &&
        (r.image === undefined ||
          (text(r.image, 180000) &&
            /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(r.image)))
    )
  )
}

export function currentMilestone(plan: GamePlan) {
  return plan.stages.find((s) => !s.done) ?? plan.stages[plan.stages.length - 1]
}
export const gameBatchSize = 5
/** A passing last seed cannot hide an earlier failure or an interrupted batch. */
export function latestGameCheck(plan: GamePlan, build: string): GameEvidence['status'] | undefined {
  if (!build || !plan.scenario) return
  const matching = plan.reviews.filter(
    (r) => r.build === build && r.scenario === plan.scenario && !r.summary.startsWith('RSI')
  )
  const latest = matching[0]
  if (!latest?.batch) return latest?.status
  const batch = matching.filter((r) => r.batch === latest.batch)
  if (batch.some((r) => r.status === 'fail')) return 'fail'
  return batch.length === gameBatchSize && batch.every((r) => r.status === 'pass')
    ? 'pass'
    : 'manual'
}

export function gameBrief(plan: GamePlan, stage = currentMilestone(plan)) {
  return {
    gameRole: stage.role,
    brief: plan.brief.slice(0, 1200),
    genre: plan.genre,
    platform: plan.platform,
    controls: plan.controls,
    winLoss: plan.goal,
    milestone: stage,
    linked: plan.resources
      .slice(0, 20)
      .map((a) => ({ asset: a.assetId, path: a.path, object: a.objectId })),
    lastTest: plan.reviews[0]?.summary.slice(0, 900)
  }
}
