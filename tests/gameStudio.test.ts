import { describe, expect, it, vi } from 'vitest'
import {
  currentMilestone,
  latestGameCheck,
  gameTask,
  gameTeamBrief,
  gameBrief,
  gameRoles,
  validGamePlan
} from '../src/shared/gameStudio'
import {
  initialGamePlan,
  designDocument
} from '../src/renderer/src/features/chat/useGameProduction'
import {
  scenario,
  defaultScenario,
  tuneRange,
  type GameTrial
} from '../src/renderer/src/features/chat/gameTrial'
import { type GamePlaytestResult } from '../src/shared/gameRuntime'

const t = (key: string) => key
describe('game production plan', () => {
  it('keeps failures and incomplete batches visible even if the last seed passed', () => {
    const plan = initialGamePlan(t)
    plan.reviews = Array.from({ length: 5 }, () => ({
      at: 'now',
      build: 'a',
      batch: 'one',
      scenario: plan.scenario,
      summary: 'test',
      status: 'pass'
    }))
    expect(latestGameCheck(plan, 'b')).toBeUndefined()
    expect(latestGameCheck(plan, 'a')).toBe('pass')
    plan.reviews.pop()
    expect(latestGameCheck(plan, 'a')).toBe('manual')
    plan.reviews[2].status = 'fail'
    expect(latestGameCheck(plan, 'a')).toBe('fail')
    plan.reviews.unshift({ ...plan.reviews[0], batch: undefined, summary: 'RSI · new suggestion' })
    expect(latestGameCheck(plan, 'a')).toBe('fail')
  })
  it('tracks the first unreviewed milestone and exports linked resources', () => {
    const plan = initialGamePlan(t, 'Pilot')
    plan.stages[0].done = true
    plan.resources.push({ name: 'Player', path: 'Assets/ship.png', type: 'png', objectId: 'ship' })
    expect(validGamePlan(plan)).toBe(true)
    expect(currentMilestone(plan).stage).toBe('prototype')
    const details = gameBrief(plan)
    expect(details.gameRole).toBe('programmer')
    expect(details.linked[0].object).toBe('ship')
    expect(designDocument(plan, 'Flight', t)).toContain('[x] **pitch')
    expect(designDocument(plan, 'Flight', t)).toContain('Assets/ship.png')
    plan.resources[0].path = '../ship.png'
    expect(validGamePlan(plan)).toBe(false)
    plan.resources = []
    plan.stages.reverse()
    expect(validGamePlan(plan)).toBe(false)
  })
  it('limits role dispatch to real roles, honors a user selection, assigns each role once', () => {
    const data = JSON.stringify({ gameRole: 'artist' })
    const task = gameTask('Draw', data, 'Details: ' + data)
    expect(gameTask(task, data, 'Details: ' + data)).toBe(task)
    const briefs = Array.from({ length: 3 }, (_, i) => gameTeamBrief(task, i, 3))
    expect(briefs[0]).toMatch(/^artist:/)
    const roles = briefs
      .join('\n')
      .split('\n')
      .map((line) => line.split(':')[0])
    expect(roles.sort()).toEqual([...gameRoles].sort())
    expect(gameTeamBrief(gameTask('[Game Studio · tester]\nCheck', data, data), 0, 1)).toMatch(
      /^tester:/
    )
    expect(gameTeamBrief('test', 0, 1)).toBe('')
    expect(gameTeamBrief('[Game Studio · root]', 0, 1)).toBe('')
    expect(gameTeamBrief(task, 0, 1)).not.toContain('producer:')
  })
})

const ship = { range: 16, x: 5, y: 3, size: 12, label: 'Relay', color: '#eeeeee', id: 'A' }
function sample(seed: string, pass = true): GamePlaytestResult {
  return {
    seed,
    steps: [],
    before: '{}',
    after: '{}',
    errors: 0,
    changed: true,
    deterministic: true,
    status: pass ? 'pass' : 'fail',
    checks: [{ name: 'score', passed: pass }]
  }
}
describe('game goal routing', () => {
  it('reserves asset generation and questions for conventional chat', async () => {
    const { gameDevelopmentIntent, rolesForGameGoal } = await import('@shared/gameAgent')
    expect(gameDevelopmentIntent('制作一款可玩的原创游戏')).toBe(true)
    expect(gameDevelopmentIntent('修复漏怪问题')).toBe(true)
    expect(gameDevelopmentIntent('调整移动速度')).toBe(true)
    expect(gameDevelopmentIntent('this one', true)).toBe(true)
    for (const text of [
      '为什么要修改？',
      '/model',
      '生成一张素材图',
      '只分析，不要改代码',
      'How should we fix this?'
    ])
      expect(gameDevelopmentIntent(text)).toBe(false)
    expect(rolesForGameGoal('优化金币掉落平衡')[1]).toBe('economist')
    expect(rolesForGameGoal('修复崩溃')[1]).toBe('tester')
    expect(rolesForGameGoal('改进美术风格')[1]).toBe('artist')
  })
})

describe('host-controlled gameplay trials', () => {
  it('rejects malformed, impossible and unscored input plans', () => {
    for (const raw of [
      '{}',
      '{',
      'null',
      '[]',
      defaultScenario.replace('48', '-1'),
      defaultScenario.replace('ArrowRight', 'unknown')
    ])
      expect(scenario(raw)).toBeUndefined()
  })
  it('selects the smallest measured passing radius with the same assertions and an unseen seed', async () => {
    const rows: GameTrial[] = []
    const probes: string[] = []
    const result = await tuneRange(
      ship,
      defaultScenario,
      async (o, plan) => {
        expect(plan.assertions?.[0].value).toBe(1)
        plan.assertions![0].value = 0
        probes.push(plan.seed!)
        return sample(plan.seed!, o.range >= 7)
      },
      (r) => rows.push(r),
      new AbortController().signal
    )
    expect(result?.range).toBe(7)
    expect(ship.range).toBe(16)
    expect(probes.filter((s) => s === 'run-1-validation')).toHaveLength(2)
    expect(probes.at(-1)).toBe('run-1-validation')
    expect(rows.at(-1)?.heldOut?.status).toBe('pass')
  })
  it('does not retain a training gain when the held-out seed regresses', async () => {
    expect(
      await tuneRange(
        ship,
        defaultScenario,
        async (o, p) => sample(p.seed!, o.range === ship.range || p.seed === 'run-1'),
        () => {},
        new AbortController().signal
      )
    ).toBeUndefined()
  })
  it('rejects an unverified or mismatched result and stops on abort', async () => {
    for (const r of [null, sample('wrong'), { ...sample('run-1'), deterministic: false }]) {
      await expect(
        tuneRange(
          ship,
          defaultScenario,
          async () => r,
          () => {},
          new AbortController().signal
        )
      ).rejects.toThrow('GAME_UNVERIFIED')
    }
    const cancel = new AbortController()
    const test = vi.fn(async () => {
      cancel.abort()
      return sample('run-1')
    })
    await expect(tuneRange(ship, defaultScenario, test, () => {}, cancel.signal)).rejects.toThrow()
    expect(test).toHaveBeenCalledTimes(1)
  })
})
