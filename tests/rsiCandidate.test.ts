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
import { InvalidRsiResponse, type RsiQuery } from '../src/main/agent/rsiModel'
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
