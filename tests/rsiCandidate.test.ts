import { LiveSteering } from '../src/main/agent/liveSteering'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultRsiConfig } from '@shared/rsi'
import {
  changesForReview,
  propose,
  review,
  type RsiProposalStep
} from '../src/main/agent/rsiCandidate'
import { InvalidRsiResponse, RsiContextLimit, type RsiQuery } from '../src/main/agent/rsiModel'
import { RsiWorkspace } from '../src/main/agent/rsiWorkspace'

let root: string
let input: Parameters<typeof propose>[0]
const query = vi.fn<RsiQuery>()
const read = { op: 'read', path: 'demo.txt' }
const edit = (before: string, after: string) => ({ op: 'edit', path: 'demo.txt', before, after })
const tool = vi.fn<NonNullable<typeof input.tool>>()
const steps: RsiProposalStep[] = []

beforeEach(() => {
  query.mockReset()
  tool.mockClear()
  steps.length = 0
  root = mkdtempSync(join(tmpdir(), 'rsi-candidate-'))
  writeFileSync(join(root, 'demo.txt'), 'first')
  input = {
    objective: 'Improve the demo.',
    config: { ...defaultRsiConfig(), allowEdits: true },
    progress: {
      stage: 'propose',
      round: 2,
      score: 0,
      stalls: 0,
      tokens: 0,
      elapsedMs: 0,
      files: [],
      history: []
    },
    best: { answer: '', files: {}, changes: '', evidence: [] },
    signal: new AbortController().signal,
    ws: new RsiWorkspace(root),
    query,
    tool,
    onStep: (step) => steps.push(step)
  }
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('resumable RSI proposals', () => {
  it('uses separate hunks for distant insertions and deletions without duplicating the middle', async () => {
    const path = '分析报告.md'
    const middle = Array.from({ length: 5000 }, (_, i) => 'section ' + i + '\r\n').join('')
    writeFileSync(join(root, path), 'old intro\r\n' + middle + 'old appendix\r\n')
    const files = await input.ws.stage({}, path, 'intro\r\nnew heading\r\n' + middle)
    const changes = await changesForReview(input.ws, files)
    expect(changes).toContain('--- 分析报告.md\n+++ 分析报告.md\n@@ -1,3 +1,4 @@')
    expect(changes).toContain('-old intro\r\n+intro\r\n+new heading\r\n')
    expect(changes).toContain('@@ -5000,4 +5001,3 @@')
    expect(changes).toContain('-old appendix\r\n')
    expect(changes).not.toContain('section 2500')
    expect(changes.length).toBeLessThan(300)
  })

  it('keeps a long unchanged middle out of large insertions and deletions', async () => {
    const lines = (prefix: string) =>
      Array.from({ length: 1500 }, (_, i) => prefix + i + '\n').join('')
    const middle = lines('unchanged ')
    writeFileSync(join(root, 'demo.txt'), lines('removed ') + middle)
    const files = await input.ws.stage({}, 'demo.txt', middle + lines('added '))
    const diff = await changesForReview(input.ws, files)
    expect(diff.match(/^@@ /gm)).toHaveLength(2)
    expect(diff.match(/^-removed /gm)).toHaveLength(1500)
    expect(diff.match(/^\+added /gm)).toHaveLength(1500)
    expect(diff).not.toContain('unchanged 750')
  })

  it('keeps final-newline edits and distinguishes a new empty file from no change', async () => {
    const files = await input.ws.stage({}, 'demo.txt', 'first\n')
    const draft = await input.ws.stage(files, '空白.md', '')
    const diff = await changesForReview(input.ws, draft)
    expect(diff).toContain(' first\n+\n')
    expect(diff).toContain('--- /dev/null\n+++ 空白.md\n@@ -0,0 +1,1 @@\n+\n')
    expect(await changesForReview(input.ws, { 'demo.txt': 'first' })).toBe('')
  })

  it('automatically repages an unpaid request without repeating graded text or dropping a veto', async () => {
    const files = await input.ws.stage({}, 'demo.txt', 'large '.repeat(9000))
    const changes = await changesForReview(input.ws, files)
    const candidate = { ...input.best, changes, files }
    const seen: string[] = []
    query.mockImplementation(async (_, __, data) => {
      const page = data.changes as string
      if (seen.length && page.length > 8000) throw new RsiContextLimit()
      seen.push(page)
      return seen.length === 2
        ? { score: 47, pass: false, reason: 'Incorrect formula' }
        : { score: 99, pass: true, reason: 'Verified' }
    })
    expect(await review('evaluate', query, 'test', input.config, candidate)).toEqual({
      score: 47,
      pass: false,
      reason: 'Incorrect formula'
    })
    expect(seen.length).toBeGreaterThan(2)
    expect(seen.join('')).toBe(changes)
    query.mockReset().mockResolvedValueOnce({ answer: 'Revised' })
    await propose({
      ...input,
      config: { ...input.config, reviewBatchChars: 100_000 },
      best: candidate
    })
    expect(query.mock.calls[0][2]).toMatchObject({ stagedFiles: ['demo.txt'] })
    expect(JSON.stringify(query.mock.calls[0][2])).not.toContain('large '.repeat(10))
  })
  it('resumes the pending request after an exhausted budget without replaying completed actions', async () => {
    query
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ actions: [edit('first', 'middle')] })
      .mockRejectedValueOnce(new Error('budget'))
    await expect(propose(input)).rejects.toThrow('budget')
    expect(steps.map((s) => s.turn)).toEqual([2, 3])
    expect(steps[0].files).toEqual({})
    expect(steps[0].evidence).toEqual(['read demo.txt 0/5\nfirst'])
    const saved = JSON.parse(JSON.stringify({ resume: steps[1], originals: input.ws.dump() }))
    const ws = new RsiWorkspace(root)
    ws.restore(saved.originals)
    await ws.assertFresh(saved.resume.files)
    query.mockResolvedValueOnce({ answer: 'Updated the draft.', actions: [edit('middle', 'last')] })
    const candidate = await propose({ ...input, ws, resume: saved.resume })
    expect(query.mock.calls.map((call) => call[2])).toMatchObject([
      { turn: 1 },
      { turn: 2 },
      { turn: 3 },
      { turn: 3, stagedFiles: ['demo.txt'], observations: saved.resume.evidence }
    ])
    expect(
      tool.mock.calls.filter(([event]) => event.state === 'start').map(([event]) => event.name)
    ).toEqual(['read', 'edit', 'edit'])
    expect(steps).toHaveLength(2)
    expect(saved.resume.files).toEqual({ 'demo.txt': 'middle' })
    expect(candidate.files).toEqual({ 'demo.txt': 'last' })
    expect(candidate.changes).toContain('-first\n+last')
    expect(readFileSync(join(root, 'demo.txt'), 'utf8')).toBe('first')
  })

  it('bounds repeated observations and sends the full change to both reviewers', async () => {
    const source = 'new content '.repeat(1500) + 'END'
    const files = await input.ws.stage({}, 'demo.txt', source)
    const changes = await changesForReview(input.ws, files)
    input.best = { answer: 'Prior draft', evidence: [], files, changes }
    input.experiences = 'Earlier example'
    input.config.criteria = input.objective
    query
      .mockResolvedValueOnce({ actions: [read, read] })
      .mockResolvedValueOnce({
        actions: [
          read,
          { ...read, offset: 6000 },
          { ...read, offset: 12000 },
          { ...read, offset: 18000 }
        ]
      })
      .mockResolvedValueOnce({ answer: 'Evidence-based draft' })
    const candidate = await propose(input)
    expect(steps[0].evidence).toHaveLength(1)
    expect(query.mock.calls[0][2]).toMatchObject({
      previous: { changes },
      experiences: input.experiences
    })
    const prompt = query.mock.calls[2][2] as { observations: string[] }
    expect(prompt.observations.join('').length).toBeLessThanOrEqual(14_400)
    expect(prompt.observations.at(-1)).toContain('END')
    expect(JSON.stringify(prompt)).not.toContain('Prior draft')
    expect(JSON.stringify(prompt)).not.toContain('Earlier example')
    expect(candidate.evidence.join('').length).toBeLessThanOrEqual(18_000)
    for (const role of ['evaluate', 'verify'] as const) {
      query.mockResolvedValueOnce({ score: 82, pass: false, reason: 'Incomplete' })
      await review(role, query, input.objective, input.config, candidate)
      expect(query.mock.calls.at(-1)?.[2]).toMatchObject({ changes, evidence: candidate.evidence })
    }
    for (const call of query.mock.calls) {
      expect(call[2]).toMatchObject({ objective: input.objective })
      expect(call[2]).not.toHaveProperty('criteria')
    }
  })

  it('treats negative limits as unlimited while retaining distinct locked checks and criteria', async () => {
    Object.assign(input.config, {
      maxTokens: -1,
      maxUsd: -1,
      maxRounds: -1,
      maxStalls: -1,
      minutes: -1,
      criteria: 'Use plain text.',
      checks: [{ kind: 'includes', path: 'demo.txt', value: 'first' }]
    })
    Object.assign(input.progress, { tokens: 100262, usd: 30, elapsedMs: 6_000_000 })
    query.mockResolvedValueOnce({ answer: 'Draft' })
    await propose(input)
    expect(query.mock.calls[0][1]).not.toContain('Budget is running low')
    expect(query.mock.calls[0][2]).toMatchObject({
      criteria: input.config.criteria,
      checks: input.config.checks
    })
  })

  it('suggests an early conclusion without inventing an answer or a seventh turn', async () => {
    input.config.maxTokens = 100_000
    input.progress.tokens = 98_000
    query.mockResolvedValue({ actions: [read] })
    await expect(propose(input)).rejects.toBeInstanceOf(InvalidRsiResponse)
    expect(query).toHaveBeenCalledTimes(6)
    expect(query.mock.calls[0][1]).toContain('Budget is running low')
    expect(query.mock.calls[5][1]).toContain('Last request')
    expect(steps.map((step) => step.turn)).toEqual([2, 3, 4, 5, 6])
    expect(steps[4].evidence).toHaveLength(1)
  })

  it('rejects invalid or unauthorized checkpoints before spending tokens', async () => {
    input.config.allowEdits = false
    const invalid: RsiProposalStep[] = [
      { turn: 7, files: {}, evidence: [] },
      { turn: 2, files: {}, evidence: ['x'.repeat(18_001)] },
      { turn: 2, files: { 'demo.txt': 'edited' }, evidence: [] }
    ]
    for (const resume of invalid) {
      await expect(propose({ ...input, resume })).rejects.toBeInstanceOf(InvalidRsiResponse)
    }
    expect(query).not.toHaveBeenCalled()
  })

  it('never saves a partially failed batch', async () => {
    query.mockResolvedValueOnce({ actions: [read, edit('missing', 'replacement')] })
    await expect(propose(input)).rejects.toBeInstanceOf(InvalidRsiResponse)
    expect(steps).toHaveLength(0)
  })
})

describe('progress-driven external proposals', () => {
  beforeEach(() => {
    input.continueWhileProgress = true
  })

  it('remembers old ranges across prompt eviction and a budget pause past the sixth request', async () => {
    writeFileSync(join(root, 'demo.txt'), 'a'.repeat(42000))
    for (let offset = 0; offset < 42000; offset += 6000)
      query.mockResolvedValueOnce({ actions: [{ ...read, offset }] })
    query.mockResolvedValueOnce({ actions: [read] }).mockRejectedValueOnce(new Error('budget'))
    await expect(propose(input)).rejects.toThrow('budget')
    const resume = JSON.parse(JSON.stringify(steps.at(-1)))
    expect(resume).toMatchObject({ turn: 9, activity: { idle: 1 } })
    expect(resume.evidence.join('').length).toBeLessThanOrEqual(18000)
    expect(JSON.stringify(resume.activity)).not.toContain('a'.repeat(100))
    query
      .mockResolvedValueOnce({ actions: [{ ...read, path: './demo.txt', offset: 1000 }] })
      .mockResolvedValueOnce({ actions: [{ ...read, offset: 42000 }] })
      .mockResolvedValueOnce({ answer: 'Done' })
    expect((await propose({ ...input, resume })).answer).toBe('Done')
    expect(steps.map((s) => s.activity?.idle)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 2, 3])
    expect(query.mock.calls.at(-1)?.[1]).toContain('No further actions')
    expect(query.mock.calls.map((c) => c[1]).join('')).not.toMatch(/6 requests|Last request/)
  })

  it('counts batches, deduplicates hits across queries, and resets on new evidence', async () => {
    const search = (q: string) => ({ op: 'search', query: q })
    vi.spyOn(input.ws, 'search')
      .mockResolvedValueOnce('x:1: alpha\nx:2: beta')
      .mockResolvedValueOnce('x:2: beta\nx:1: different snippet')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('x:3: gamma')
      .mockResolvedValue('')
    for (const actions of [
      [search('a')],
      [search('beta')],
      [search('nothing'), { op: 'read', path: 'missing' }],
      [search('gamma')],
      [search('empty')],
      [search('empty again')],
      [search('empty'), search('empty')]
    ])
      query.mockResolvedValueOnce({ actions, progress: 'I found something.' })
    query.mockResolvedValueOnce({ answer: 'Finished from evidence.' })
    await propose(input)
    expect(steps.map((s) => s.activity?.idle)).toEqual([0, 1, 2, 0, 1, 2, 3])
    expect(query.mock.calls.at(-1)?.[1]).toContain('No further actions')
  })

  it('does not execute more tools if the agent ignores the summary-only request', async () => {
    query
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ actions: [edit('first', 'bad')], answer: 'changed' })
    await expect(propose(input)).rejects.toThrow(/连续 3|3 batches/)
    expect(query).toHaveBeenCalledTimes(5)
    expect(tool.mock.calls.some(([event]) => event.name === 'edit')).toBe(false)
    expect(readFileSync(join(root, 'demo.txt'), 'utf8')).toBe('first')
  })

  it('counts only net new edit states and rejects invalid stored activity', async () => {
    for (const content of ['first', 'A', 'B', 'A', 'B', 'B'])
      query.mockResolvedValueOnce({ actions: [{ op: 'write', path: 'demo.txt', content }] })
    query.mockResolvedValueOnce({ answer: 'Proposed change' })
    const candidate = await propose(input)
    expect(steps.map((s) => s.activity?.idle)).toEqual([1, 0, 0, 1, 2, 3])
    expect(candidate.files['demo.txt']).toBe('B')
    const resume = { ...steps.at(-1)!, activity: { idle: -1, seen: [], reads: [] } }
    await expect(propose({ ...input, resume })).rejects.toBeInstanceOf(InvalidRsiResponse)
    expect(query).toHaveBeenCalledTimes(7)
  })
})

describe('live proposal steering', () => {
  it('keeps a finished tool, skips the rest of its obsolete batch and continues the same draft', async () => {
    const steering = new LiveSteering()
    const local = vi.fn<RsiQuery>()
    const staged = { op: 'write', path: 'other.txt', content: 'saved' }
    local
      .mockResolvedValueOnce({
        actions: [staged, read, edit('first', 'wrong')],
        answer: 'outdated'
      })
      .mockResolvedValueOnce({ answer: 'corrected' })
    vi.spyOn(input.ws, 'read').mockImplementationOnce(async () => {
      steering.receive('skip the final edit')
      return 'first'
    })
    const result = await propose({ ...input, query: Object.assign(local, { steering }) })
    expect(result.answer).toBe('corrected')
    expect(result.evidence).toContain('read demo.txt 0/5\nfirst')
    expect(result.files).toEqual({ 'other.txt': 'saved' })
    expect(local.mock.calls[1][2]).toMatchObject({ stagedFiles: ['other.txt'] })
    expect(tool.mock.calls.some(([e]) => e.name === 'edit')).toBe(false)
  })
  it('allows a new direction even when an idle proposal was about to close', async () => {
    const steering = new LiveSteering()
    const local = vi.fn<RsiQuery>()
    for (let i = 0; i < 3; i++)
      local.mockResolvedValueOnce({ actions: [{ op: 'read', path: 'missing' }] })
    local
      .mockImplementationOnce(async () => {
        steering.receive('check demo')
        return { answer: 'not found' }
      })
      .mockResolvedValueOnce({ actions: [read] })
      .mockResolvedValueOnce({ answer: 'found' })
    const candidate = await propose({
      ...input,
      continueWhileProgress: true,
      query: Object.assign(local, { steering })
    })
    expect(candidate.answer).toBe('found')
    expect(local.mock.calls[3][1]).toContain('No further actions')
    expect(local.mock.calls[4][1]).not.toContain('No further actions')
  })
})
