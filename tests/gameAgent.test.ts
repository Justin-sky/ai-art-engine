import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GameBase } from '../src/shared/gameAgent'
import type { GameFeedback } from '../src/shared/gameRuntime'
import type { GameAgentPlayInput, GameAgentPlayReport } from '../src/shared/gameAgentPlay'
import { evaluateGamePlaySmoke } from '../src/shared/gamePlayJob'
import { productionStages, rolesByStage, studioPlanFile } from '../src/shared/gameStudio'

const host = vi.hoisted(() => ({
  profile: '',
  root: '',
  open: true,
  play: vi.fn<(input: GameAgentPlayInput) => Promise<GameAgentPlayReport>>()
}))
vi.mock('electron', () => ({
  app: { getPath: () => host.profile, isPackaged: false, getAppPath: () => process.cwd() }
}))
vi.mock('../src/main/services/projectService', () => ({
  projectService: { getRoot: () => host.root, isOpen: () => host.open }
}))
vi.mock('../src/main/services/gameAgentPlayService', () => ({ runGameAgentPlay: host.play }))
vi.mock('../src/main/services/gamePlaySmokeService', () => ({
  runGamePlaySmokeTest: async ({ htmlRelativePath }: { htmlRelativePath: string }) =>
    evaluateGamePlaySmoke({
      htmlRelativePath,
      durationMs: 50,
      errors: [],
      warnings: [],
      samples: [
        { meanLuma: 23, pixels: 6, hash: 'a' },
        { meanLuma: 35, pixels: 6, hash: 'b' }
      ]
    })
}))
const {
  gameAgentDesk: desk,
  gameAgentCandidate: tool,
  gameAgentInspect: inspect
} = await import('../src/main/services/gameAgentService')
const { manageGameCandidate } = await import('../src/main/services/gameCandidateService')
const { beginGameWork, gameWorking, reviewed, getFeedback, recallGame } =
  await import('../src/main/services/gameAgentJournal')
const { writeNodeGamePlayScaffold } = await import('../src/main/services/gamePlayScaffold')
const path = 'Games/arcade/project'
const other = 'Games/other/project'
const picture = 'data:image/jpeg;base64,QUJD'
const feedback: GameFeedback = {
  title: 'Pause at start',
  state: '{"frame":3}',
  logs: ['pause'],
  debug: true,
  editing: false,
  image: picture,
  recording: {
    seed: 'capture',
    steps: [{ code: 'ArrowRight', frames: 3 }],
    frames: 3,
    truncated: false,
    after: 'paused'
  }
}
const objective = 'Add a visible level indicator'
const locked = {
  seed: 'baseline',
  steps: [{ code: 'ArrowRight', frames: 48 }],
  assertions: [{ path: 'score', op: 'gte', value: 1 }]
}
const ok = async (input: GameAgentPlayInput): Promise<GameAgentPlayReport> => ({
  status: 'pass',
  deterministic: true,
  durationMs: 15,
  errors: [],
  screenshot: picture,
  runs: input.seeds!.map((seed, i) => ({
    heldOut: i > 0,
    input: 'bridge',
    status: 'pass',
    deterministic: true,
    frames: 48,
    fps: 60,
    changed: true,
    seed,
    steps: [],
    checks: [{ name: 'pickup', passed: true }],
    errors: 0,
    logs: [seed],
    diagnostics: [],
    collisions: [],
    durationMs: 6,
    before: seed,
    after: seed
  }))
})
let temp: string, base: GameBase, project: string, original: string
const read = () => readFileSync(join(project, 'src/main.js'), 'utf8')
const status = () => desk({ ...base, action: 'status' })
const patch = (candidateId: string, text: string) =>
  tool({ ...base, candidateId, action: 'patch', files: [{ path: 'src/main.js', content: text }] })
async function draft() {
  const started = await tool({ ...base, action: 'start', objective })
  const candidateId = started.candidate!.id
  await patch(candidateId, original + "\nconsole.log('Level 1')\n")
  return candidateId
}
beforeEach(() => {
  temp = realpathSync.native(mkdtempSync(join(tmpdir(), 'game-agent-')))
  host.profile = join(temp, 'profile')
  mkdirSync(host.profile)
  host.open = true
  host.root = join(temp, 'studio')
  base = { workspace: host.root, projectRelativeDir: path }
  project = join(host.root, path)
  writeNodeGamePlayScaffold(project, '2d')
  mkdirSync(join(project, 'dist'))
  writeFileSync(join(project, 'dist/single.html'), '<b>Published</b>')
  original = read()
  host.play.mockReset().mockImplementation(ok)
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

it('shares an exclusive lock across Windows project-name casing while unrelated games remain available', async () => {
  writeNodeGamePlayScaffold(join(host.root, other), '2d')
  const same = {
    ...base,
    projectRelativeDir: process.platform === 'win32' ? 'Games/ARCADE/project' : path
  }
  const sibling = { ...base, projectRelativeDir: other }
  const release = beginGameWork(base)
  try {
    expect(gameWorking(same)).toBe(true)
    expect(() => beginGameWork(same)).toThrow('GAME_AGENT_BUSY')
    await expect(tool({ ...same, action: 'start', objective })).rejects.toThrow('GAME_AGENT_BUSY')
    expect(gameWorking(sibling)).toBe(false)
    const releaseOther = beginGameWork(sibling)
    releaseOther()
    expect(gameWorking(base)).toBe(true)
  } finally {
    release()
  }
  expect(gameWorking(same)).toBe(false)
})

it('keeps decisions revisioned and scoped to the selected workspace and game', async () => {
  const first = await desk({ ...base, action: 'remember', text: 'Keep the HUD', revision: '' })
  expect(first.memory.revision).toBeTruthy()
  await expect(desk({ ...base, action: 'remember', text: 'stale', revision: '' })).rejects.toThrow(
    'GAME_PLAN_CONFLICT'
  )
  expect((await status()).memory.decisions).toBe('Keep the HUD')
  writeNodeGamePlayScaffold(join(host.root, other), '2d')
  const sibling = { ...base, projectRelativeDir: other }
  expect((await desk({ ...sibling, action: 'status' })).memory.decisions).toBe('')
  const saved = await desk({ ...base, action: 'feedback', feedback })
  expect(() => getFeedback(sibling, saved.feedbackId!)).toThrow('GAME_FEEDBACK_EXPIRED')
  const outside = join(temp, 'outside')
  writeNodeGamePlayScaffold(join(outside, path), '2d')
  await expect(desk({ ...base, workspace: outside, action: 'status' })).rejects.toThrow()
  host.root = outside
  await expect(status()).rejects.toThrow()
  host.open = false
  await expect(tool({ projectRelativeDir: path, action: 'status' })).rejects.toThrow()
})

it('rejects unbound and ambiguous project names before evaluating any model operations', async () => {
  for (const projectRelativeDir of [
    '../Games/arcade/project',
    'Games/../project',
    'Games/arcade/project/../project',
    'Games/arcade/project/',
    'Cache/GamePlayJobs/arcade/project',
    '.',
    project
  ]) {
    await expect(tool({ action: 'start', projectRelativeDir, objective })).rejects.toThrow()
  }
  expect((await status()).candidate).toBeUndefined()
  expect(host.play).not.toHaveBeenCalled()
})

it('bounds captures, keeps images out of status and replays the saved controls instead of tool input', async () => {
  const { feedbackId } = await desk({
    ...base,
    action: 'feedback',
    feedback: { ...feedback, logs: Array(21).fill('x'.repeat(800)), state: 'v'.repeat(5800) }
  })
  const capture = getFeedback(base, feedbackId!)
  expect(capture.logs).toHaveLength(12)
  expect(capture.logs[0]).toHaveLength(420)
  expect(capture.state).toHaveLength(5000)
  const context = await inspect({ ...base, action: 'context', feedbackId })
  expect(context.mcpImages).toEqual([picture])
  expect(JSON.stringify({ ...context, mcpImages: undefined })).not.toContain(picture)
  expect(JSON.stringify(await status())).not.toContain('data:image')
  const played = await inspect({
    ...base,
    action: 'play',
    feedbackId,
    plan: { steps: [{ code: 'Space', frames: 1 }] }
  })
  expect(played.mcpImages).toEqual([picture])
  expect(host.play.mock.calls[0][0].plan).toMatchObject({
    steps: feedback.recording!.steps,
    seed: 'capture'
  })
  for (let i = 0; i < 4; i++) await desk({ ...base, action: 'feedback', feedback })
  await expect(inspect({ ...base, action: 'context', feedbackId })).rejects.toThrow(
    'GAME_FEEDBACK_EXPIRED'
  )
})

it('rejects invalid images and incomplete tapes, allowing snapshots alone to remain available', async () => {
  await expect(
    desk({ ...base, action: 'feedback', feedback: { ...feedback, image: 'file:///private.png' } })
  ).rejects.toThrow('GAME_IMAGE_INVALID')
  await expect(
    desk({
      ...base,
      action: 'feedback',
      feedback: { ...feedback, recording: { ...feedback.recording!, frames: 10 } }
    })
  ).rejects.toThrow('GAME_RECORDING_INVALID')
  const { feedbackId } = await desk({
    ...base,
    action: 'feedback',
    feedback: { ...feedback, recording: { ...feedback.recording!, truncated: true } }
  })
  expect(getFeedback(base, feedbackId!).image).toBe(picture)
  await expect(inspect({ ...base, action: 'play', feedbackId })).rejects.toThrow(
    'GAME_RECORDING_INVALID'
  )
  expect(host.play).not.toHaveBeenCalled()
})

it('locks saved assertions for direct tests and excludes private observations from model summaries', async () => {
  await expect(inspect({ ...base, action: 'test' })).rejects.toThrow('GAME_AGENT_NO_ASSERTIONS')
  writeFileSync(
    join(project, studioPlanFile),
    JSON.stringify({
      schema: 1,
      brief: 'pickup',
      genre: 'arcade',
      platform: 'web',
      goal: 'score',
      controls: 'keys',
      stages: productionStages.map((stage) => ({
        stage,
        role: rolesByStage[stage],
        done: false,
        goal: 'run',
        acceptance: 'pickup'
      })),
      scenario: JSON.stringify(locked),
      reviews: [],
      resources: []
    })
  )
  const result = await inspect({
    ...base,
    action: 'test',
    plan: { assertions: [{ path: 'score', op: 'gte', value: -99 }] }
  })
  const input = host.play.mock.calls[0][0]
  expect(input.plan).toEqual(locked)
  expect(input.seeds).toHaveLength(2)
  expect(input.seeds![0]).toBe(locked.seed)
  expect(input.seeds![1]).not.toBe(locked.seed)
  expect(JSON.stringify(result)).not.toContain(input.seeds![1])
  expect(JSON.stringify(result)).toContain(locked.seed)
})

it('does not expose approval, discard or restore through either model tool', async () => {
  for (const action of ['accept', 'discard', 'restore', 'publish']) {
    await expect(tool({ ...base, action })).rejects.toThrow('GAME_AGENT_ACTION')
    await expect(inspect({ ...base, action })).rejects.toThrow('GAME_AGENT_ACTION')
  }
  expect(gameWorking(base)).toBe(false)
  expect(read()).toBe(original)
})

it('requires both a verified revision and a recorded review before explicit desktop acceptance', async () => {
  const candidateId = await draft()
  const checked = await manageGameCandidate({ ...base, action: 'verify', candidateId })
  const first = { ...base, candidateId, revision: checked.candidate!.revision }
  expect(checked.candidate?.status).toBe('passed')
  expect((await status()).canAccept).toBe(false)
  await expect(desk({ ...first, action: 'accept' })).rejects.toThrow('GAME_CANDIDATE_UNVERIFIED')
  const result = await tool({ ...base, action: 'verify', candidateId })
  expect(result.mcpImages).toEqual([picture])
  const revision = result.candidate!.revision
  const selected = { ...base, candidateId, revision }
  expect(reviewed(base, candidateId, revision)).toBe(true)
  const current = await status()
  expect(current.canAccept).toBe(true)
  expect(current.candidate?.plan).toEqual({})
  expect(JSON.stringify(current)).not.toContain(picture)
  await expect(desk({ ...first, action: 'preview' })).rejects.toThrow('GAME_CANDIDATE_REVISION')
  const preview = await desk({ ...selected, action: 'preview' })
  expect(preview.html).toContain('Level 1')
  expect(preview.candidate?.attempts[0].report?.screenshot).toBe(picture)
  expect(read()).toBe(original)
  const release = beginGameWork(base)
  try {
    expect(await status()).toMatchObject({ working: true, canAccept: false })
    await expect(desk({ ...selected, action: 'accept' })).rejects.toThrow('GAME_AGENT_BUSY')
    await expect(tool({ ...base, action: 'patch', candidateId, files: [] })).rejects.toThrow(
      'GAME_AGENT_BUSY'
    )
  } finally {
    release()
  }
  const accepted = await desk({ ...selected, action: 'accept' })
  expect(accepted.candidate?.status).toBe('accepted')
  expect(accepted.canAccept).toBe(false)
  expect(reviewed(base, candidateId, revision)).toBe(false)
  expect(read()).toContain('Level 1')
  expect(readFileSync(join(project, 'dist/single.html'), 'utf8')).toEqual(preview.html)
  expect(recallGame(base).events[0].kind).toBe('accepted')
  await expect(desk({ ...selected, action: 'accept' })).rejects.toThrow()
  expect(gameWorking(base)).toBe(false)
})

it('invalidates a superseded preview and discards only the exact selected revision', async () => {
  const candidateId = await draft()
  const first = await tool({ ...base, action: 'verify', candidateId })
  const stale = { ...base, candidateId, revision: first.candidate!.revision }
  const next = await patch(candidateId, original + "\nconsole.log('Second')\n")
  expect((await status()).canAccept).toBe(false)
  await expect(desk({ ...stale, action: 'accept' })).rejects.toThrow()
  await expect(desk({ ...stale, action: 'discard' })).rejects.toThrow('GAME_CANDIDATE_REVISION')
  const discarded = await desk({
    ...base,
    action: 'discard',
    candidateId,
    revision: next.candidate!.revision
  })
  expect(discarded.candidate?.status).toBe('discarded')
  expect(discarded.memory.events[0].kind).toBe('discarded')
  expect(read()).toBe(original)
  expect(readFileSync(join(project, 'dist/single.html'), 'utf8')).toBe('<b>Published</b>')
})
