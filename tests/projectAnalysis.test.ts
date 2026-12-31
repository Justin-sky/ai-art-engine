import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultRsiConfig } from '@shared/rsi'
import { ProjectAnalysis } from '../src/main/agent/projectAnalysis'
import { propose } from '../src/main/agent/rsiCandidate'
import type { RsiQuery } from '../src/main/agent/rsiQuery'
import { RsiWorkspace } from '../src/main/agent/rsiWorkspace'

let root: string
let ws: RsiWorkspace
let controller: AbortController
let analysis: ProjectAnalysis
const base = 'Assets/_Game/Scripts/Gameplay/'
const stage = base + 'Stage.cs'
const read = (path: string) => ({ op: 'read', path })
const search = (query: string) => ({ op: 'search', query })
const query = vi.fn<RsiQuery>()
const tool = vi.fn()
const files = {}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'project-analysis-'))
  mkdirSync(join(root, base), { recursive: true })
  ws = new RsiWorkspace(root)
  controller = new AbortController()
  analysis = new ProjectAnalysis(ws, controller.signal, true)
  query.mockReset()
  tool.mockClear()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const run = () =>
  propose({
    objective: 'Inspect weapons, scoring and wave progression.',
    config: { ...defaultRsiConfig(), allowEdits: false },
    progress: {
      stage: 'propose',
      round: 1,
      score: 0,
      stalls: 0,
      tokens: 0,
      elapsedMs: 0,
      files: [],
      history: []
    },
    best: { answer: '', files: {}, changes: '', evidence: [] },
    signal: controller.signal,
    ws,
    query,
    analysis,
    tool
  })

describe('Codex project inspection', () => {
  // Opt-in I/O stress case for changes to Unity project discovery and paging.
  it.runIf(process.env.AIART_LARGE_PROJECT === '1')(
    'inspects a physical Unity-sized tree beyond the old discovery, byte and file cutoffs',
    async () => {
      const art = join(root, 'Assets', 'Art')
      mkdirSync(art)
      for (let i = 0; i < 12_500; i++) writeFileSync(join(art, i + '.png.meta'), 'guid: unused')
      for (let i = 0; i < 1200; i++) {
        const code = 'class Player' + i + ' { int attack = 6; }\n' + '// game logic\n'.repeat(700)
        writeFileSync(join(root, base, 'Player' + i + '.cs'), code)
      }
      writeFileSync(join(root, base, 'ZZFinal.cs'), 'class Last { int combo = 712345; }')
      const inventory = vi.spyOn(ws, 'sourcePaths')
      const source = vi.spyOn(ws, 'source')
      const before = Date.now()
      expect(await analysis.sources.search('712345', {}, files, 8192)).toContain('ZZFinal.cs:1')
      const cold = Date.now() - before
      const warmStart = Date.now()
      const results: string[] = []
      do {
        results.push(await analysis.sources.search('attack', {}, files, 16384))
      } while (results.at(-1)?.includes('repeat for next page'))
      expect(results.join('').match(/int attack/g)).toHaveLength(1200)
      expect(inventory).toHaveBeenCalledOnce()
      expect(source).toHaveBeenCalledTimes(1201)
      const warm = Date.now() - warmStart
      await ws.assertFresh(files, controller.signal)
      console.info({ cold, warm, pages: results.length, verified: Object.keys(ws.dump()).length })
    },
    180_000
  )

  it('follows real line offsets beyond the writable size and checks freshness before acceptance', async () => {
    const source =
      'class Stage {\r\n' + '  // line of game logic\r\n'.repeat(14000) + '  int bonus = 135;\r\n}'
    writeFileSync(join(root, stage), source)
    await expect(ws.read(stage, files)).rejects.toMatchObject({ code: 'rsi.fileLimit' })
    const page = await analysis.sources.read(
      stage,
      { startLine: 14002, endLine: 14002 },
      files,
      4096
    )
    expect(page).toContain('14002|  int bonus = 135;')
    expect(page).not.toContain('14003|')
    expect(analysis.context().reads[0]).toContain('14002-14002')
    const first = await analysis.sources.read(stage, {}, files, 26000)
    const offset = Number(/nextOffset=(\d+)/.exec(first)?.[1])
    expect(offset).toBeGreaterThan(6000)
    expect(await analysis.sources.read(stage, {}, files, 26000)).toContain(' ' + offset + '/')
    await ws.assertFresh(files)
    await expect(ws.stage(files, stage, 'small')).rejects.toMatchObject({ code: 'rsi.fileLimit' })
    writeFileSync(join(root, stage), source.replace('135', '123'))
    await expect(ws.assertFresh(files)).rejects.toMatchObject({ code: 'rsi.fileConflict' })
  })

  it('keeps findings, open questions and file ranges after raw observations roll off', async () => {
    const paths = Array.from({ length: 30 }, (_, i) => base + 'Stage' + i + '.cs')
    paths.forEach((path, i) =>
      writeFileSync(join(root, path), 'int reward' + i + ' = 13;\n' + '// chunk\n'.repeat(1800))
    )
    const finding = 'Stage0.cs:1 gives 13 points'
    query.mockImplementation(async (_, instructions, data) => {
      const { turn, observations, analysis } = data as {
        turn: number
        observations: string[]
        analysis: ReturnType<ProjectAnalysis['context']>
      }
      expect(instructions).not.toMatch(/No further actions|6000 characters|6 requests this round/)
      if (turn === 31) {
        expect(analysis.fileCount).toBe(30)
        expect(analysis.reads[0]).toContain('Stage0.cs lines 1-1801 (complete)')
        expect(analysis.findings).toEqual([finding])
        expect(analysis.openQuestions).toBe('Check drops')
        expect(observations.join('')).not.toContain('int reward0')
        expect(observations.join('')).toContain('int reward29')
        return { answer: 'Done' }
      }
      return {
        actions: [read(paths[turn - 1])],
        ...(turn === 2 ? { findings: finding, openQuestions: 'Check drops' } : {})
      }
    })
    expect((await run()).answer).toBe('Done')
    expect(query).toHaveBeenCalledTimes(31)
  })

  it('retains and recalls older records and accepts more than six independent reads', async () => {
    const requests = Array.from({ length: 10 }, (_, i) => {
      const path = base + 'Weapon' + i + '.cs'
      writeFileSync(join(root, path), 'class Weapon' + i + ' {}')
      return read(path)
    })
    query
      .mockResolvedValueOnce({ actions: requests })
      .mockResolvedValueOnce({
        findings: Array.from(
          { length: 1000 },
          (_, i) => 'Weapon0.cs:1 verified update number ' + i
        ),
        actions: [{ op: 'recall', query: 'update number 0' }]
      })
      .mockResolvedValueOnce({ answer: 'done' })
    await run()
    expect(query.mock.calls[1][2]).toMatchObject({ analysis: { fileCount: 10 } })
    const after = JSON.stringify(query.mock.calls[2][2])
    expect(after).toContain('earlier records available via recall')
    expect(after).toContain('verified update number 0')
    expect(after).toContain('verified update number 999')
  })

  it('moves from duplicate reads to an unopened hit and then broadens a missing definition', async () => {
    const wave = base + 'Wave.cs'
    writeFileSync(join(root, stage), 'class Stage { Wave wave; }')
    writeFileSync(join(root, wave), 'class Wave {\n  int count = 14;\n}')
    writeFileSync(join(root, base, 'Bonus.cs'), 'struct Reward { int points; }')
    query
      .mockResolvedValueOnce({ actions: [search('Wave'), read(stage)] })
      .mockResolvedValueOnce({ actions: [read(stage)] })
      .mockResolvedValueOnce({ actions: [search('class Reward')] })
      .mockResolvedValueOnce({ answer: 'Done' })
    await run()
    expect(JSON.stringify(query.mock.calls[2][2])).toContain('2|  int count = 14;')
    expect(JSON.stringify(query.mock.calls[3][2])).toContain('struct Reward')
    expect(tool.mock.calls.map(([event]) => event.args)).toContain(JSON.stringify({ path: wave }))
  })

  it('pauses a genuinely repeated plan with its findings and does not publish a successful conclusion', async () => {
    writeFileSync(join(root, stage), 'int score = 5;')
    query.mockResolvedValue({ actions: [read(stage)], findings: 'Stage.cs:1 gives five points.' })
    const result = await run()
    expect(result.answer).toMatch(/^WORKFLOW_PARTIAL:/)
    expect(result.answer).toContain('Stage.cs:1 gives five points.')
    expect(
      query.mock.calls.some(([, , data]) =>
        JSON.stringify(data).includes('new path, line range or symbol')
      )
    ).toBe(true)
    expect(result.files).toEqual({})
    expect(result.changes).toBe('')
  })

  it('retains the full workflow source index while keeping individual prompts pageable', () => {
    const standalone = new ProjectAnalysis(ws, controller.signal, false)
    for (const reader of [analysis, standalone]) {
      for (let i = 0; i < 1200; i++) {
        const path = base + 'Stage' + i + '.cs'
        reader.sources.coverage.set(path, { path, lines: '1-200', spans: [[0, 4000]] })
      }
    }
    expect(analysis.inspectedSources().split('\n')).toHaveLength(1200)
    expect(analysis.inspectedSources()).toContain('Stage0.cs')
    expect(analysis.inspectedSources()).toContain('Stage1199.cs')
    expect(standalone.inspectedSources()).toBe(analysis.context().reads.join('\n'))
    expect(standalone.inspectedSources()).not.toContain('Stage0.cs')
  })

  it('checks unread hits before pausing on an early partial reply, then accepts a verified result', async () => {
    writeFileSync(join(root, stage), 'class Stage { int reward = 12; }')
    query
      .mockResolvedValueOnce({ actions: [search('reward')] })
      .mockResolvedValueOnce({
        answer: 'WORKFLOW_PARTIAL: Need the definition\n\nStage.cs has a reward.'
      })
      .mockResolvedValueOnce({ answer: 'Verified Stage.cs:1, reward = 12.' })
    expect((await run()).answer).toContain('Verified Stage.cs:1')
    expect(query).toHaveBeenCalledTimes(3)
    expect(JSON.stringify(query.mock.calls[2][2])).toContain('1|class Stage')
    expect(JSON.stringify(query.mock.calls[2][2])).toContain('Stage.cs has a reward')
  })

  it('considers new reads submitted along with a provisional result before pausing', async () => {
    writeFileSync(join(root, stage), 'class Stage { int reward = 12; }')
    query
      .mockResolvedValueOnce({
        actions: [read(stage)],
        answer: 'WORKFLOW_PARTIAL: Checking a source\n\nReward is pending.'
      })
      .mockResolvedValueOnce({ answer: 'Verified Stage.cs:1, reward = 12.' })
    expect((await run()).answer).toContain('Verified Stage.cs:1')
    expect(query).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(query.mock.calls[1][2])).toContain('1|class Stage')
  })

  it('follows outstanding search pages even after reading all visible hits', async () => {
    writeFileSync(join(root, stage), 'reward\n'.repeat(1200))
    writeFileSync(join(root, 'outside.cs'), 'reward outside')
    query
      .mockResolvedValueOnce({
        actions: [{ ...search('reward'), path: base, ext: 'cs' }, read(stage)]
      })
      .mockResolvedValueOnce({ answer: 'WORKFLOW_PARTIAL: Need more hits\n\nFound rewards.' })
      .mockResolvedValueOnce({ answer: 'Done' })
    expect((await run()).answer).toBe('Done')
    expect(query).toHaveBeenCalledTimes(3)
    const observations = query.mock.calls[2][2].observations as string[]
    expect(observations.at(-1)).toContain('search reward')
    expect(observations.at(-1)).toContain('Stage.cs:')
    expect(observations.at(-1)).not.toContain('outside.cs')
  })

  it('preserves a real blocker when every known source has been read', async () => {
    writeFileSync(join(root, stage), 'class Stage {}')
    const answer = 'WORKFLOW_PARTIAL: Missing data\n\nStage.cs contains no drops.'
    query.mockResolvedValueOnce({ actions: [read(stage)] }).mockResolvedValueOnce({ answer })
    expect((await run()).answer).toBe(answer)
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('paginates all matching lines, reuses the inventory and supports path and extension filters', async () => {
    writeFileSync(join(root, stage), 'class Stage {\n' + '  int combo = 4;\n'.repeat(150) + '}')
    writeFileSync(join(root, 'Other.cs'), 'combo outside scope')
    writeFileSync(join(root, base, 'Stage.asset'), 'combo outside extension')
    const inventory = vi.spyOn(ws, 'sourcePaths')
    const scan = vi.spyOn(ws, 'source')
    const pages: string[] = []
    for (let i = 0; i < 16; i++) {
      const page = await analysis.sources.search('combo', { path: base, ext: 'cs' }, files, 1024)
      pages.push(page)
      if (!page.includes('repeat for next page')) break
    }
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.join('')).not.toContain('outside')
    expect(pages.join('').match(/int combo/g)).toHaveLength(150)
    expect(pages.at(-1)).toContain('Stage.cs:151:')
    expect(
      await analysis.sources.search('combo', { path: base, ext: '.cs' }, files, 1024)
    ).toContain('exhausted')
    expect(inventory).toHaveBeenCalledOnce()
    expect(scan).toHaveBeenCalledOnce()
  })

  it('checks the entire source before showing any page and keeps cancellation and read-only controls', async () => {
    writeFileSync(
      join(root, stage),
      'class Stage {}\n' + 'x\n'.repeat(150000) + 'password="hidden"'
    )
    writeFileSync(join(root, '.env'), 'hidden')
    for (const path of [stage, '.env', '../other.cs']) {
      await expect(
        analysis.sources.read(path, { startLine: 1, endLine: 1 }, files, 1024)
      ).rejects.toBeDefined()
    }
    expect(await analysis.sources.search('Stage', {}, files, 1024)).not.toContain('class Stage')
    query.mockResolvedValueOnce({ actions: [{ op: 'write', path: stage, content: 'changed' }] })
    await expect(run()).rejects.toThrow()
    controller.abort(new Error('user stopped'))
    await expect(analysis.sources.search('test', {}, files, 1024)).rejects.toThrow('user stopped')
    await expect(run()).rejects.toThrow('user stopped')
  })
})
