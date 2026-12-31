import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { LiveSteering } from '../src/main/agent/liveSteering'
import type { RsiInfer } from '../src/main/agent/rsiQuery'
import type { TeamEvent } from '../src/main/agent/teamTasks'
import type { GameAgentPlayInput, GameAgentPlayReport } from '../src/shared/gameAgentPlay'
import type { GameBase } from '../src/shared/gameAgent'
import { productionStages, rolesByStage, studioPlanFile } from '../src/shared/gameStudio'
import { evaluateGamePlaySmoke } from '../src/shared/gamePlayJob'

// Keep the real planner, virtual file tools, candidate archive, bundler and journal.
// Only the provider responses, open desktop project and Chromium observations are simulated.
const host = vi.hoisted(() => ({
  root: '',
  profile: '',
  play: vi.fn<(input: GameAgentPlayInput, signal?: AbortSignal) => Promise<GameAgentPlayReport>>()
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => host.profile, getAppPath: () => process.cwd() }
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { getRoot: () => host.root, isOpen: () => true }
}))
vi.mock('../src/main/services/gameAgentPlayService', () => ({ runGameAgentPlay: host.play }))
vi.mock('../src/main/services/gamePlaySmokeService', () => ({
  runGamePlaySmokeTest: async ({ htmlRelativePath }: { htmlRelativePath: string }) => {
    const candidate = readFileSync(join(host.root, htmlRelativePath), 'utf8')
    expect(candidate).toContain('<!DOCTYPE html>')
    expect(candidate).not.toContain('/*APP_JS*/')
    return evaluateGamePlaySmoke({
      htmlRelativePath,
      durationMs: 100,
      errors: [],
      warnings: [],
      samples: [
        { meanLuma: 44, pixels: 20, hash: 'a' },
        { meanLuma: 67, pixels: 20, hash: 'b' }
      ]
    })
  }
}))
const { GameDevelopment, runGameTurn } = await import('../src/main/agent/gameDevelopment')
const { writeNodeGamePlayScaffold } = await import('../src/main/services/gamePlayScaffold')
const { manageGameCandidate } = await import('../src/main/services/gameCandidateService')
const { reviewed, gameWorking, saveFeedback, recallGame, rememberGame } =
  await import('../src/main/services/gameAgentJournal')
const path = 'Games/runner/project'
const source = path + '/src/main.js'
const objective = 'Adjust movement speed and verify the pickup'
const original = 'const speed = 3 /'
const slow = 'const speed = 1 /'
const fixed = 'const speed = 4 /'
const baselineImage = 'data:image/jpeg;base64,QUFB'
const feedbackImage = 'data:image/jpeg;base64,QkJC'
const trialImage = 'data:image/jpeg;base64,Q0ND'
const locked = {
  seed: 'locked-run',
  steps: [{ code: 'ArrowRight', frames: 48 }],
  assertions: [{ path: 'score', op: 'gte', value: 1 }]
}
const recording = {
  seed: 'recorded',
  steps: [{ code: 'KeyD', held: ['Space'], frames: 28 }],
  frames: 28,
  after: '{"score":0}',
  truncated: false
}
const response = (object: unknown) => ({ text: JSON.stringify(object) })
const edit = (before: string, after: string) =>
  response({
    actions: [{ op: 'edit', path: source, before, after }],
    answer: 'Staged the movement update.'
  })
const status = async () => (await manageGameCandidate({ ...base, action: 'status' })).candidate!
let temp: string, base: GameBase, oldSource: string
let controller: AbortController
let events: TeamEvent[]
const event = (e: TeamEvent) => events.push(e)
const read = () => readFileSync(join(host.root, source), 'utf8')
function unchanged() {
  expect(read()).toBe(oldSource)
  expect(readFileSync(join(host.root, path, 'dist/single.html'), 'utf8')).toBe('<b>old build</b>')
  expect(gameWorking(base)).toBe(false)
}
function report(input: GameAgentPlayInput, failHeldOut = false): GameAgentPlayReport {
  const test = input.mode === 'test'
  return {
    status: test ? (failHeldOut ? 'fail' : 'pass') : 'manual',
    deterministic: true,
    durationMs: 100,
    errors: failHeldOut ? ['locked seed failed the pickup'] : [],
    screenshot: test ? trialImage : baselineImage,
    runs: input.seeds!.map((seed, index) => {
      const fail = failHeldOut && index > 0
      return {
        input: 'bridge',
        heldOut: index > 0,
        deterministic: true,
        status: fail ? 'fail' : 'pass',
        durationMs: 40,
        errors: 0,
        logs: [],
        diagnostics: [],
        changed: true,
        collisions: [],
        frames: 48,
        seed: index ? '' : seed,
        steps: [],
        before: '',
        after: index ? '' : '{"score":0,"x":42}',
        checks: [{ name: 'pickup', passed: !fail }]
      }
    })
  }
}
function start(
  infer: RsiInfer,
  feedbackId?: string,
  reviewers?: RsiInfer[],
  candidateId?: string,
  steering?: LiveSteering
) {
  const flow = new GameDevelopment(
    host.root,
    { objective, projectRelativeDir: path, feedbackId, candidateId },
    event
  )
  return {
    flow,
    done: runGameTurn({
      flow,
      steering,
      infer,
      reviewers,
      event,
      objective,
      workspace: host.root,
      signal: controller.signal
    })
  }
}
beforeEach(() => {
  temp = realpathSync.native(mkdtempSync(join(tmpdir(), 'game-development-')))
  host.profile = join(temp, 'profile')
  mkdirSync(host.profile)
  host.root = join(temp, 'workspace')
  base = { workspace: host.root, projectRelativeDir: path }
  const project = join(host.root, path)
  writeNodeGamePlayScaffold(project, '2d')
  oldSource = read()
  mkdirSync(join(project, 'dist'))
  writeFileSync(join(project, 'dist/single.html'), '<b>old build</b>')
  writeFileSync(
    join(project, studioPlanFile),
    JSON.stringify({
      schema: 1,
      brief: objective,
      controls: 'Arrows',
      platform: 'web',
      genre: 'runner',
      goal: 'Collect the pickup',
      stages: productionStages.map((stage) => ({
        stage,
        role: rolesByStage[stage],
        goal: 'Move',
        acceptance: 'Collect',
        done: false
      })),
      scenario: JSON.stringify(locked),
      resources: [],
      reviews: []
    })
  )
  controller = new AbortController()
  events = []
  host.play.mockReset().mockImplementation(async (input) => report(input))
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

it('plans with observations, fixes a failed replay and marks only the revised candidate for human review', async () => {
  const feedbackId = saveFeedback(base, {
    title: 'Missed pickup',
    state: '{"x":30}',
    debug: false,
    editing: false,
    image: feedbackImage,
    logs: ['missed on turn 1'],
    recording
  })
  rememberGame(base, 'Preserve the existing controls', '')
  let firstFailure = ''
  let tests = 0
  host.play.mockImplementation(async (input) => {
    expect(read()).toBe(oldSource)
    if (input.mode === 'play') {
      expect(input.plan?.steps).toEqual(recording.steps)
      return report(input)
    }
    expect(input.seeds).toHaveLength(2)
    expect(input.seeds![0]).not.toEqual(input.seeds![1])
    return report(input, ++tests === 1)
  })
  const infer = vi.fn<RsiInfer>(async (req) => {
    const prompt = JSON.parse(req.prompt)
    expect(req.prompt).not.toContain('data:image')
    if (!prompt.turn) {
      expect(prompt.feedback.title).toBe('Missed pickup')
      expect(prompt.history.decisions).toContain('Preserve')
      expect(prompt.observation.runs[0].after).toContain('"x":42')
      expect(prompt.locked).toEqual(locked.assertions)
      expect(flow.image()).toBe(feedbackImage)
      return response({
        plan: 'Check movement first',
        manual: 'Check feel',
        test: {
          seed: 'model override',
          steps: [{ code: 'Wait', frames: 1 }],
          assertions: [{ path: 'player.x', op: 'changed' }]
        }
      })
    }
    if (prompt.round === 1 && prompt.turn === 1)
      return response({ actions: [{ op: 'read', path: source }] })
    if (prompt.round === 1) {
      expect(prompt.observations.join('')).toContain(original)
      return edit(original, slow)
    }
    expect(prompt.round).toBe(2)
    expect(prompt.previous.feedback).toContain('locked seed failed the pickup')
    expect(flow.image()).toBe(trialImage)
    const c = await status()
    firstFailure = c.revision
    expect(c.status).toBe('failed')
    expect(reviewed(base, c.id, c.revision)).toBe(false)
    expect(read()).toBe(oldSource)
    return edit(slow, fixed)
  })
  const { flow, done } = start(infer, feedbackId)
  expect(await done).toContain('Staged the movement update.')
  const c = await status()
  expect(c.attempts.map((a) => a.status)).toEqual(['passed', 'failed'])
  expect(c.plan).toEqual(locked)
  expect(c.additionalPlan).toMatchObject({ seed: recording.seed, steps: recording.steps })
  expect(tests).toBe(4)
  expect(reviewed(base, c.id, firstFailure)).toBe(false)
  expect(reviewed(base, c.id, c.revision)).toBe(true)
  const staged = await manageGameCandidate({
    ...base,
    action: 'read',
    candidateId: c.id,
    path: 'src/main.js'
  })
  expect(staged.content).toBe(oldSource.replace(original, fixed))
  expect(events).toContainEqual(
    expect.objectContaining({ type: 'tool', name: 'read', state: 'done' })
  )
  expect(recallGame(base).events.map((e) => e.kind)).toEqual(
    expect.arrayContaining(['goal', 'observed', 'lesson', 'test', 'failed', 'review'])
  )
  unchanged()
})

it('repairs a real bundler error using the failed virtual source without touching the published game', async () => {
  const broken = 'const speed = ??? /'
  const infer = vi.fn<RsiInfer>(async (req) => {
    const prompt = JSON.parse(req.prompt)
    if (!prompt.turn) return response({ plan: 'Tune the pickup speed' })
    if (prompt.round === 1) return edit(original, broken)
    expect(prompt.round).toBe(2)
    expect(prompt.previous.feedback).toBeTruthy()
    expect(prompt.previous.changes).toContain(broken)
    const failed = await status()
    expect(failed.status).toBe('failed')
    expect(failed.attempts[0].report).toBeUndefined()
    expect(reviewed(base, failed.id, failed.revision)).toBe(false)
    expect(host.play).toHaveBeenCalledTimes(1)
    expect(read()).toBe(oldSource)
    return edit(broken, fixed)
  })
  const { done, flow } = start(infer)
  await done
  expect(infer).toHaveBeenCalledTimes(3)
  expect(flow.image()).toBe(trialImage)
  expect(host.play).toHaveBeenCalledTimes(2)
  const c = await status()
  expect(c.attempts.map((a) => a.status)).toEqual(['passed', 'failed'])
  expect(reviewed(base, c.id, c.revision)).toBe(true)
  unchanged()
})

it('discards a new empty proposal after an answer-only turn and leaves the next task available', async () => {
  const infer = vi.fn<RsiInfer>(async (req) => {
    const prompt = JSON.parse(req.prompt)
    return prompt.turn
      ? response({ answer: 'No changes needed.' })
      : response({ plan: 'Inspect the current speed' })
  })
  expect(await start(infer).done).toBe('No changes needed.')
  const empty = await status()
  expect(empty.status).toBe('discarded')
  expect(empty.attempts).toEqual([])
  expect(reviewed(base, empty.id, empty.revision)).toBe(false)
  expect(host.play.mock.calls.map(([input]) => input.mode)).toEqual(['play'])
  const followup: RsiInfer = async (req) =>
    JSON.parse(req.prompt).turn ? edit(original, fixed) : response({ plan: 'Adjust pickup speed' })
  await start(followup).done
  const next = await status()
  expect(next.id).not.toBe(empty.id)
  expect(next.status).toBe('passed')
  unchanged()
})

it('resumes only the selected draft and reads, modifies and retains its staged source across turns', async () => {
  const { candidate } = await manageGameCandidate({ ...base, action: 'start', objective })
  const candidateId = candidate!.id
  const prior = oldSource.replace(original, slow)
  const bonus = 'export const bonus = 42'
  await manageGameCandidate({
    ...base,
    action: 'patch',
    candidateId,
    files: [
      { path: 'src/main.js', content: prior },
      { path: 'src/bonus.js', content: bonus }
    ]
  })
  const infer = vi.fn<RsiInfer>(async (req) => {
    const prompt = JSON.parse(req.prompt)
    expect(prompt.turn).toBeDefined()
    if (prompt.turn === 1)
      return response({
        actions: [
          { op: 'read', path: source },
          { op: 'read', path: path + '/src/bonus.js' }
        ]
      })
    expect(prompt.observations.join('\n')).toContain(slow)
    expect(prompt.observations.join('\n')).toContain(bonus)
    return edit(slow, fixed)
  })
  await expect(start(infer).done).rejects.toThrow('GAME_CANDIDATE_ACTIVE')
  expect(infer).not.toHaveBeenCalled()
  expect((await status()).status).toBe('draft')
  const feedbackId = saveFeedback(base, {
    title: 'Test again',
    state: '{}',
    debug: false,
    editing: false,
    logs: [],
    recording
  })
  await start(infer, feedbackId, undefined, candidateId).done
  expect(infer).toHaveBeenCalledTimes(2)
  const current = await status()
  expect(current.id).toBe(candidateId)
  expect(current.attempts[0].recordedPlan?.steps).toEqual(recording.steps)
  expect(current.attempts[0].recordedReport?.status).toBe('pass')
  expect(current.status).toBe('passed')
  expect(reviewed(base, current.id, current.revision)).toBe(true)
  const staged = async (file: string) =>
    (await manageGameCandidate({ ...base, action: 'read', candidateId, path: file })).content
  expect(await staged('src/main.js')).toBe(oldSource.replace(original, fixed))
  expect(await staged('src/bonus.js')).toBe(bonus)
  expect(() => readFileSync(join(host.root, path, 'src/bonus.js'))).toThrow()
  unchanged()
})

it('retains staged game changes when an in-flight review is superseded', async () => {
  const steering = new LiveSteering()
  const infer: RsiInfer = async (req) => {
    const data = JSON.parse(req.prompt)
    if (!data.turn) return response({ plan: 'Change the speed' })
    if (!data.liveSteering) return edit(original, slow)
    expect(data.liveSteering).toEqual(['increase it instead'])
    expect(data.previous.changes).toContain(slow)
    return edit(slow, fixed)
  }
  const reviewer = vi.fn<RsiInfer>(async () => {
    if (!steering.revision) {
      steering.receive('increase it instead')
      return { text: 'obsolete' }
    }
    return response({ pass: true, score: 92, reason: 'checked' })
  })
  await start(infer, undefined, [reviewer], undefined, steering).done
  expect(reviewer).toHaveBeenCalledTimes(2)
  const candidate = await status()
  expect(reviewed(base, candidate.id, candidate.revision)).toBe(true)
  expect(steering.receive('after closing')).toBe(false)
  unchanged()
})

it('blocks after a repeated rejection by an independent reviewer without approving a technically passing draft', async () => {
  let turns = 0
  const infer: RsiInfer = async () =>
    ++turns === 1
      ? response({ plan: 'Review the baseline' })
      : turns === 2
        ? edit(original, fixed)
        : response({ answer: 'Unchanged' })
  const reviewer = vi.fn<RsiInfer>(async (req) => {
    expect(req.role).toBe('evaluate')
    expect(JSON.parse(req.prompt).evidence.join('')).toContain('Host playtest:')
    return response({ pass: false, score: 62, reason: 'Missing keyboard coverage' })
  })
  await expect(start(infer, undefined, [reviewer]).done).rejects.toThrow(
    'Missing keyboard coverage'
  )
  expect(reviewer).toHaveBeenCalledTimes(2)
  const c = await status()
  expect(c.status).toBe('passed')
  expect(reviewed(base, c.id, c.revision)).toBe(false)
  expect(recallGame(base).events[0].kind).toBe('blocked')
  unchanged()
})

it('rejects attempts to bypass the candidate with edits outside the selected project', async () => {
  let turns = 0
  const infer: RsiInfer = async () =>
    ++turns === 1
      ? response({ plan: 'Read source' })
      : response({
          actions: [{ op: 'write', path: 'other.js', content: 'noop()' }],
          answer: 'Outside'
        })
  await expect(start(infer).done).rejects.toThrow('GAME_CANDIDATE_PROTECTED')
  expect(() => readFileSync(join(host.root, 'other.js'))).toThrow()
  expect((await status()).attempts).toEqual([])
  unchanged()
})

it('cancels during playtesting, releases the exclusive lock and never marks the candidate ready', async () => {
  let turns = 0
  const infer: RsiInfer = async () =>
    ++turns === 1 ? response({ plan: 'Tune controls' }) : edit(original, fixed)
  host.play.mockImplementation(async (input) => {
    if (input.mode === 'test') controller.abort(new Error('Stop playtesting'))
    return report(input)
  })
  await expect(start(infer).done).rejects.toThrow('Stop playtesting')
  const c = await status()
  expect(reviewed(base, c.id, c.revision)).toBe(false)
  expect(recallGame(base).events.map((e) => e.kind)).not.toContain('review')
  unchanged()
})

it('supplies the original screenshot to planning and immediately cancels even when inference ignores abort', async () => {
  const infer = vi.fn<RsiInfer>(async () => {
    expect(flow.image()).toBe(baselineImage)
    controller.abort(new Error('Stop planning'))
    return new Promise<never>(() => {})
  })
  const { done, flow } = start(infer)
  await expect(done).rejects.toThrow('Stop planning')
  expect(await status()).toBeUndefined()
  expect(infer).toHaveBeenCalledOnce()
  unchanged()
})
