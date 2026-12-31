import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultRsiConfig, validateRsiConfig, type RsiProgress } from '@shared/rsi'
import { runRsiLoop, clearRsiRun } from '../src/main/agent/rsiLoop'
import { RsiLearning } from '../src/main/agent/rsiLearning'
import type { RsiInfer, RsiRequest } from '../src/main/agent/rsiModel'

vi.mock('../src/main/agent/piModelResolver', () => ({ piMultiApiStreamFn: vi.fn() }))

type Options = Parameters<typeof runRsiLoop>[0]
let home: string
let workspace: string
let file: string
let options: Options
let controller: AbortController
let log: RsiProgress[]
let requests: RsiRequest[]
const passed = { score: 98, pass: true, reason: 'Checks passed' }
const answer = { answer: 'Result' }
const edit = (before: string, after: string) => ({ op: 'edit', path: 'demo.txt', before, after })
const write = (content: string, path = 'demo.txt') => ({ op: 'write', path, content })
const change = { ...answer, actions: [edit('first', 'last')] }
function script(...queue: unknown[]): RsiInfer {
  return async (req) => {
    requests.push(req)
    if (!queue.length) throw new Error('Unexpected call: ' + req.role)
    const next = queue.shift()
    return { text: typeof next === 'string' ? next : JSON.stringify(next), input: 50, output: 20 }
  }
}
function disk(): string {
  return readFileSync(file, 'utf8')
}
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'rsi-loop-'))
  workspace = join(home, 'demo')
  mkdirSync(workspace)
  file = join(workspace, 'demo.txt')
  writeFileSync(file, 'first')
  controller = new AbortController()
  log = []
  requests = []
  options = {
    home,
    workspace,
    id: 'task',
    objective: 'Improve demo text',
    resume: false,
    signal: controller.signal,
    config: { ...defaultRsiConfig(), learn: false, evolve: false },
    progress: (p) => log.push(p),
    approve: vi.fn(async () => false),
    infer: script(answer, passed, passed)
  }
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(home, { recursive: true, force: true })
})

describe('Host-controlled acceptance', () => {
  it('persists paid batches across pauses, verifies every character again, then asks once', async () => {
    const content = '新段落😄'.repeat(9000) + 'END'
    options.config = {
      ...options.config,
      allowEdits: true,
      reviewBatchChars: 8000,
      maxTokens: 60_000
    }
    options.infer = async (req) => {
      requests.push(req)
      const draft = { answer: 'Finished', actions: [write(content)] }
      return {
        text: JSON.stringify(req.role === 'propose' ? draft : passed),
        input: req.role === 'evaluate' && requests.length === 3 ? 61_000 : 80,
        output: 100
      }
    }
    const paused = await runRsiLoop(options)
    expect(paused.progress.budget?.kind).toBe('tokens')
    expect(paused.progress.stage).toBe('evaluate')
    expect(requests).toHaveLength(3)
    expect(disk()).toBe('first')
    expect(options.approve).not.toHaveBeenCalled()
    options.approve = vi.fn(async (_q, diff) => {
      for (const role of ['evaluate', 'verify']) {
        const pages = requests.filter((r) => r.role === role).map((r) => JSON.parse(r.prompt))
        expect(pages.length).toBeGreaterThan(4)
        expect(pages.map((p) => p.changes).join('')).toBe(diff)
        pages.forEach((p, i) => {
          expect(p.changes.length).toBeLessThanOrEqual(8000)
          expect(p.batch).toMatchObject({ current: i + 1, total: pages.length })
        })
      }
      expect(diff).toContain('+' + content)
      expect(disk()).toBe('first')
      return true
    })
    const resumed = await runRsiLoop({
      ...options,
      resume: true,
      budget: { minutes: -1, maxTokens: -1, maxUsd: -1 }
    })
    expect(resumed.completed).toBe(true)
    expect(options.approve).toHaveBeenCalledOnce()
    expect(disk()).toBe(content)
  })

  it.each(['evaluate', 'verify'])(
    'rejects the entire draft on a late %s batch veto',
    async (role) => {
      options.config = { ...options.config, allowEdits: true, maxRounds: 1 }
      options.infer = async (req) => {
        requests.push(req)
        const batch = JSON.parse(req.prompt).batch
        const result =
          req.role === 'propose'
            ? { answer: 'Draft', actions: [write('a'.repeat(70_000))] }
            : req.role === role && batch?.current === 2
              ? { score: 99, pass: false, reason: 'Missing line' }
              : passed
        return { text: JSON.stringify(result) }
      }
      const result = await runRsiLoop(options)
      expect(result.completed).toBe(false)
      expect(result.progress.history.at(-1)?.reason).toContain('Missing line')
      expect(requests.filter((r) => r.role === role)).toHaveLength(3)
      expect(options.approve).not.toHaveBeenCalled()
      expect(disk()).toBe('first')
    }
  )
  it('retries a failed game replay and stages the verified result for a human without committing it', async () => {
    const verify = vi.fn().mockResolvedValueOnce('replay missed the target').mockResolvedValue('')
    const ready = vi.fn(async () => 'play candidate')
    options.game = {
      projectRelativeDir: 'Games/demo/project',
      prepare: async () => 'play the selected scene',
      initialCandidate: async () => ({ files: {}, changes: '', answer: '', evidence: [] }),
      verify,
      ready,
      close: async () => {}
    }
    options.config.allowEdits = true
    options.infer = script(
      change,
      { answer: 'improved game', actions: [write('revised')] },
      passed,
      passed
    )
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.text).toContain('play candidate')
    expect(verify).toHaveBeenCalledTimes(2)
    expect(ready).toHaveBeenCalledTimes(1)
    expect(requests[1].prompt).toContain('replay missed the target')
    expect(options.approve).not.toHaveBeenCalled()
    expect(readFileSync(file, 'utf8')).toBe('first')
    await expect(runRsiLoop({ ...options, resume: true, game: undefined })).rejects.toThrow()
  })
  it('announces review milestones once, without disclosing unaccepted proposals or grader messages', async () => {
    const stages: string[] = []
    const notes: string[] = []
    options.note = (text) => {
      stages.push(log.at(-1)!.stage)
      notes.push(text)
    }
    options.infer = script(
      { answer: 'unverified answer' },
      { score: 80, pass: false, reason: 'grader feedback' },
      answer,
      passed,
      passed
    )
    const result = await runRsiLoop(options)
    expect(stages).toEqual(['evaluate', 'verify'])
    expect(notes.join(' ')).not.toMatch(/unverified answer|grader feedback|Checks passed/)
    expect(notes[1]).toContain('98/100')
    expect(result.text).toBe('Result')
    expect(requests).toHaveLength(5)
  })
  it('separates the original evidence and review transcripts from the candidate', async () => {
    options.infer = script({ actions: [{ op: 'read', path: 'demo.txt' }] }, answer, passed, passed)
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.progress.score).toBe(98)
    expect(result.progress.history.map((r) => r.round)).toEqual([0, 1])
    expect(result.progress.tokens).toBe(280)
    expect(requests.map((r) => r.role)).toEqual(['propose', 'propose', 'evaluate', 'verify'])
    expect(requests[1].prompt).toContain('first')
    expect(requests[2].prompt).toContain('first')
    expect(requests[3].prompt).not.toContain(passed.reason)
    expect(options.approve).not.toHaveBeenCalled()
  })
  it('keeps only the best branch; a lower score cannot affect the next trial or the disk', async () => {
    options.config.allowEdits = true
    options.infer = script(
      { ...answer, actions: [edit('first', 'better')] },
      { ...passed, score: 70, pass: false },
      { ...answer, actions: [edit('better', 'regressed')] },
      { ...passed, score: 40, pass: false },
      { ...answer, actions: [edit('better', 'best')] },
      passed,
      passed
    )
    options.approve = vi.fn(async (_q, diff) => {
      expect(disk()).toBe('first')
      expect(diff).toContain('-first\n+best')
      expect(diff).not.toContain('regressed')
      return true
    })
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.progress.history.map((h) => h.accepted)).toEqual([false, true, false, true])
    expect(result.progress.files).toEqual(['demo.txt'])
    expect(log.map((p) => p.stage)).toContain('rollback')
    expect(disk()).toBe('best')
  })
  it('never lets the candidate loosen an acceptance check or inject its score', async () => {
    options.config = {
      ...options.config,
      allowEdits: true,
      maxStalls: 1,
      checks: [{ path: 'demo.txt', kind: 'includes', value: 'required' }]
    }
    options.infer = script({ ...change, checks: [], pass: true, score: 100, criteria: 'new' })
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(false)
    expect(requests.map((r) => r.role)).toEqual(['propose'])
    expect(result.text).toContain('demo.txt')
    expect(disk()).toBe('first')
  })
  it('enforces syntax checks without executing candidate JS, including in the baseline', async () => {
    writeFileSync(file, 'throw new Error("unreachable")')
    options.config.checks = [
      { path: 'demo.txt', kind: 'javascript' },
      { path: 'demo.txt', kind: 'excludes', value: 'bad' }
    ]
    expect((await runRsiLoop(options)).completed).toBe(true)
    options.id = 'second'
    options.config.maxRounds = 1
    options.infer = script(answer)
    writeFileSync(file, 'const (')
    expect((await runRsiLoop(options)).completed).toBe(false)
  })
  it('checks new JSON files even without explicit user tests', async () => {
    options.config = { ...options.config, maxRounds: 1, allowEdits: true }
    options.infer = script({ ...answer, actions: [write('{', 'new.json')] })
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(false)
    expect(result.text).toContain('new.json')
    expect(existsSync(join(workspace, 'new.json'))).toBe(false)
  })
  it('rejects unauthorized writes and invalid or empty model results, then stops on stalls', async () => {
    options.config.maxStalls = 3
    options.infer = script(change, 'broken', {})
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(false)
    expect(result.progress.stalls).toBe(3)
    expect(result.progress.round).toBe(3)
    expect(options.approve).not.toHaveBeenCalled()
    expect(disk()).toBe('first')
  })
  it('does not promote a vetoed 100 or leave the next round unable to improve', async () => {
    options.config.allowEdits = true
    options.infer = script(
      change,
      { ...passed, score: 100 },
      { pass: false, score: 99, reason: 'missing proof' },
      answer,
      passed,
      passed
    )
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.progress.history[1].accepted).toBe(false)
    expect(requests[3].prompt).toContain('missing proof')
    expect(disk()).toBe('first')
  })
  it('declining a verified edit discards it and skips reflection', async () => {
    options.config = { ...defaultRsiConfig(), allowEdits: true }
    options.infer = script(change, passed, passed)
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(false)
    expect(options.approve).toHaveBeenCalledOnce()
    expect(requests).toHaveLength(3)
    expect(disk()).toBe('first')
    expect(new RsiLearning(home, workspace).library().lessons).toHaveLength(0)
  })
  it('never replaces an intervening change after approval', async () => {
    options.config.allowEdits = true
    options.infer = script(change, passed, passed)
    options.approve = async () => {
      writeFileSync(file, 'external')
      return true
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    expect(disk()).toBe('external')
  })
})

describe('Budgets and recovery', () => {
  const unlimited = { minutes: -1, maxTokens: -1, maxUsd: -1 }
  it('unlimited defaults pass the old time, token, round, stall and price ceilings', async () => {
    vi.useFakeTimers()
    options.config.inputUsdPerMillion = 15
    options.config.outputUsdPerMillion = 100
    let rounds = 0
    options.infer = async (req) => {
      vi.advanceTimersByTime(95_000)
      if (req.role === 'propose') rounds++
      const response =
        req.role === 'propose'
          ? answer
          : rounds < 12
            ? { ...passed, pass: false, score: 55 }
            : passed
      return { text: JSON.stringify(response), input: 4000, output: 2000 }
    }
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.progress.round).toBe(12)
    expect(result.progress.tokens).toBeGreaterThan(100000)
    expect(result.progress.elapsedMs).toBeGreaterThan(30 * 60_000)
    expect(result.progress.usd).toBeGreaterThan(0)
    expect(result.progress.budget).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('resumes a paid tool batch from the next action without re-reading or writing early', async () => {
    options.config = { ...options.config, allowEdits: true, maxTokens: 1000 }
    options.tool = vi.fn()
    options.infer = async () => ({
      text: JSON.stringify({ actions: [edit('first', 'next')] }),
      input: 900,
      output: 200
    })
    const paused = await runRsiLoop(options)
    expect(paused.completed).toBe(false)
    expect(paused.progress.budget?.kind).toBe('tokens')
    expect(paused.text).toContain('1,100')
    expect(disk()).toBe('first')
    expect(options.approve).not.toHaveBeenCalled()
    await expect(runRsiLoop({ ...options, resume: true })).rejects.toThrow()
    await expect(
      runRsiLoop({ ...options, resume: true, budget: { ...unlimited, maxTokens: 1099 } })
    ).rejects.toThrow()
    const approved = vi.fn(async () => true)
    const resumed = await runRsiLoop({
      ...options,
      resume: true,
      budget: unlimited,
      approve: approved,
      infer: script({ ...answer, actions: [edit('next', 'last')] }, passed, passed)
    })
    expect(JSON.parse(requests[0].prompt).turn).toBe(2)
    expect(resumed.completed).toBe(true)
    expect(resumed.progress.tokens).toBe(1310)
    expect(options.tool).toHaveBeenCalledTimes(4)
    expect(approved).toHaveBeenCalledOnce()
    expect(disk()).toBe('last')
  })
  it('continues with verification only after a token overrun in scoring', async () => {
    options.config = { ...options.config, maxTokens: 4000, allowEdits: true }
    options.infer = async (req) => {
      requests.push(req)
      return req.role === 'propose'
        ? { text: JSON.stringify(change), input: 100, output: 100 }
        : { text: JSON.stringify(passed), input: 3000, output: 900 }
    }
    const paused = await runRsiLoop(options)
    expect(paused.progress.stage).toBe('verify')
    expect(paused.progress.budget).toMatchObject({ kind: 'tokens' })
    expect(options.approve).not.toHaveBeenCalled()
    expect(disk()).toBe('first')
    const resumed = await runRsiLoop({
      ...options,
      resume: true,
      budget: { ...unlimited, maxTokens: 30000 },
      infer: script(passed),
      approve: async () => true
    })
    expect(requests.map((req) => req.role)).toEqual(['propose', 'evaluate', 'verify'])
    expect(resumed.completed).toBe(true)
    expect(disk()).toBe('last')
  })
  it('identifies estimated cost separately, rejects removing it by omission, and supports explicit -1', async () => {
    options.config = {
      ...options.config,
      maxUsd: 0.000001,
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 2
    }
    const paused = await runRsiLoop(options)
    expect(paused.progress.budget?.kind).toBe('cost')
    expect(paused.text).toContain('$0.000001')
    expect(requests).toHaveLength(0)
    await expect(
      runRsiLoop({ ...options, resume: true, budget: { minutes: -1, maxTokens: -1 } })
    ).rejects.toThrow()
    expect((await runRsiLoop({ ...options, resume: true, budget: unlimited })).completed).toBe(true)
  })
  it('supports long finite deadlines beyond the single Node timeout range', async () => {
    vi.useFakeTimers()
    options.config.minutes = 50_000
    const infer = options.infer
    options.infer = async (req) => {
      if (req.role === 'propose') vi.advanceTimersByTime(2_147_483_648)
      return infer(req)
    }
    expect((await runRsiLoop(options)).completed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('retries just the truncated assessment and leaves the proposal and stall counter intact', async () => {
    options.config = { ...options.config, allowEdits: true, maxRounds: 1, maxStalls: 1 }
    const success = script(change, passed, passed)
    let truncated = false
    options.infer = async (req) => {
      if (req.role === 'evaluate' && !truncated) {
        requests.push(req)
        truncated = true
        return { text: '{"score":100', error: 'length', input: 200, output: req.maxTokens }
      }
      return success(req)
    }
    options.approve = vi.fn(async () => true)
    const result = await runRsiLoop(options)
    expect(requests.map((r) => r.role)).toEqual(['propose', 'evaluate', 'evaluate', 'verify'])
    expect(requests[1].prompt).toEqual(requests[2].prompt)
    expect(requests.map((r) => r.maxTokens)).toEqual([8192, 4096, 8192, 4096])
    expect(log.some((p) => p.stage === 'evaluate' && p.retry?.maxTokens === 8192)).toBe(true)
    expect(result.progress.retry).toBeUndefined()
    expect(result.progress).toMatchObject({ round: 1, stalls: 0, tokens: 200 + 4096 + 3 * 70 })
    expect(result.completed).toBe(true)
    expect(options.approve).toHaveBeenCalledOnce()
    expect(disk()).toBe('last')
  })

  it('stops after one larger retry without executing a truncated payload or reporting stagnation', async () => {
    options.config.allowEdits = true
    options.infer = async (req) => {
      requests.push(req)
      return { text: JSON.stringify(change), error: 'length', input: 50, output: 0 }
    }
    const result = await runRsiLoop(options)
    expect(requests.map((r) => r.maxTokens)).toEqual([8192, 16384])
    expect(result.progress).toMatchObject({ tokens: 8192 + 16384 + 100, stalls: 0, round: 1 })
    expect(result.progress.history).toHaveLength(1)
    expect(result.text).toContain('16384')
    expect(result.text).not.toContain('无提升')
    expect(result.completed).toBe(false)
    expect(options.approve).not.toHaveBeenCalled()
    expect(disk()).toBe('first')
  })

  it('respects the real provider ceiling and only retries when the limit can grow', async () => {
    options.infer = async (req) => {
      requests.push(req)
      return { text: '', error: 'length', input: 100 }
    }
    options.infer.reasoningTokens = 2048
    options.infer.outputLimit = () => 12000
    await runRsiLoop(options)
    expect(requests.map((r) => r.maxTokens)).toEqual([10240, 12000])
    requests = []
    options.infer.outputLimit = () => 4096
    const result = await runRsiLoop({ ...options, id: 'small' })
    expect(requests.map((r) => r.maxTokens)).toEqual([4096])
    expect(result.progress.stalls).toBe(0)
    options.infer.outputLimit = () => 1
    const tiny = await runRsiLoop({ ...options, id: 'tiny' })
    expect(tiny.completed).toBe(false)
    expect(requests).toHaveLength(1)
  })
  it('does not spend a second reservation when the token budget is nearly exhausted', async () => {
    options.config.maxTokens = 10000
    options.infer = async (req) => {
      requests.push(req)
      return { text: '', error: 'length', input: 500, output: req.maxTokens }
    }
    const result = await runRsiLoop(options)
    expect(requests).toHaveLength(1)
    expect(result.progress).toMatchObject({ tokens: 8692, stalls: 0 })
  })
  it('refuses inconsistent settings and invalid run IDs before inference', async () => {
    expect(validateRsiConfig({ ...defaultRsiConfig(), maxUsd: 1 })).toBe(false)
    expect(validateRsiConfig({ ...defaultRsiConfig(), maxStalls: NaN })).toBe(false)
    await expect(runRsiLoop({ ...options, id: '../bad' })).rejects.toThrow()
    await expect(runRsiLoop({ ...options, resume: true })).rejects.toThrow()
    expect(requests).toHaveLength(0)
  })
  it('stops before unaffordable calls and meters provider usage across all calls', async () => {
    options.config = {
      ...options.config,
      maxUsd: 0.000001,
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 2
    }
    expect((await runRsiLoop(options)).completed).toBe(false)
    expect(requests).toHaveLength(0)
    options.config.maxUsd = 1
    options.id = 'budget'
    const result = await runRsiLoop(options)
    expect(result.progress.usd).toBeCloseTo(0.00027)
  })
  it('honors a provider reporting more tokens than estimated; no second model call', async () => {
    options.config.maxTokens = 1000
    options.infer = vi.fn(async () => ({ text: JSON.stringify(answer), input: 980, output: 60 }))
    const result = await runRsiLoop(options)
    expect(options.infer).toHaveBeenCalledOnce()
    expect(result.completed).toBe(false)
    expect(result.progress.tokens).toBe(1040)
  })
  it('enforces the deadline even if the model ignores abort requests', async () => {
    vi.useFakeTimers()
    options.config.minutes = 1
    let start!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    options.infer = () => new Promise(() => start())
    const result = runRsiLoop(options)
    await started
    await vi.advanceTimersByTimeAsync(61000)
    const paused = await result
    expect(paused.completed).toBe(false)
    expect(paused.progress.budget).toEqual({ kind: 'time', required: 2 })
    expect(
      (
        await runRsiLoop({
          ...options,
          resume: true,
          budget: unlimited,
          infer: script(answer, passed, passed)
        })
      ).completed
    ).toBe(true)
  })
  it('charges elapsed time when the user pauses a pending model call', async () => {
    vi.useFakeTimers()
    options.infer = async () => {
      vi.advanceTimersByTime(23000)
      controller.abort()
      return { text: '{}' }
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    const state = JSON.parse(readFileSync(join(home, 'rsi-runs', 'task.json'), 'utf8'))
    expect(state.progress.elapsedMs).toBeGreaterThanOrEqual(23000)
  })
  it('keeps a paused reservation, pins the original configuration, and cleans up on end', async () => {
    options.infer = async () => {
      controller.abort()
      return { text: '{}' }
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    const reserved = JSON.parse(readFileSync(join(home, 'rsi-runs', 'task.json'), 'utf8')).progress
      .tokens
    expect(log.at(-1)!.tokens).toBe(0)
    expect(reserved).toBeGreaterThan(0)
    options.resume = true
    options.signal = new AbortController().signal
    options.infer = script(answer, passed, passed)
    await expect(
      runRsiLoop({ ...options, config: { ...options.config, allowEdits: true } })
    ).rejects.toThrow()
    const resumed = await runRsiLoop(options)
    expect(resumed.completed).toBe(true)
    expect(resumed.progress.tokens).toBe(reserved + 210)
    expect((await runRsiLoop(options)).text).toBe(resumed.text)
    clearRsiRun(home, options.id)
    expect(existsSync(join(home, 'rsi-runs', 'task.json'))).toBe(false)
  })
  it('re-asks after a pause in approval without repeating completed evaluations', async () => {
    options.config.allowEdits = true
    options.infer = script(change, passed, passed)
    options.approve = async () => {
      controller.abort()
      return true
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    expect(disk()).toBe('first')
    const result = await runRsiLoop({
      ...options,
      resume: true,
      signal: new AbortController().signal,
      approve: async () => true
    })
    expect(result.completed).toBe(true)
    expect(requests).toHaveLength(3)
    expect(disk()).toBe('last')
  })
  it('validates a legacy single-span approval and presents the same edits as two hunks', async () => {
    const middle = Array.from({ length: 10 }, (_, i) => 'section ' + i)
    const before = ['header', ...middle, 'footer']
    const after = ['new header', ...middle, 'new footer']
    writeFileSync(file, before.join('\n'))
    options.config.allowEdits = true
    options.infer = script({ ...answer, actions: [write(after.join('\n'))] }, passed, passed)
    options.approve = async () => {
      controller.abort()
      return false
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    const path = join(home, 'rsi-runs', 'task.json')
    const state = JSON.parse(readFileSync(path, 'utf8'))
    state.best.changes = [
      '--- demo.txt',
      '+++ demo.txt',
      '@@ -1,12 +1,12 @@',
      ...before.map((line) => '-' + line),
      ...after.map((line) => '+' + line),
      ''
    ].join('\n')
    writeFileSync(path, JSON.stringify(state))
    const resumed = await runRsiLoop({
      ...options,
      resume: true,
      signal: new AbortController().signal,
      approve: async (_, diff) => {
        expect(diff.match(/^@@ /gm)).toHaveLength(2)
        expect(diff).not.toContain('section 5')
        expect(diff).toContain('-header\n+new header')
        expect(diff).toContain('-footer\n+new footer')
        return true
      }
    })
    expect(resumed.completed).toBe(true)
    expect(requests).toHaveLength(3)
    expect(disk()).toBe(after.join('\n'))
  })
  it('refuses to show an outdated diff or write a different candidate after recovery', async () => {
    options.config.allowEdits = true
    options.infer = script(change, passed, passed)
    options.approve = async () => {
      controller.abort()
      return false
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    const path = join(home, 'rsi-runs', 'task.json')
    const state = JSON.parse(readFileSync(path, 'utf8'))
    state.best.files['demo.txt'] = 'different'
    writeFileSync(path, JSON.stringify(state))
    const approve = vi.fn(async () => true)
    await expect(
      runRsiLoop({ ...options, resume: true, signal: new AbortController().signal, approve })
    ).rejects.toThrow()
    expect(approve).not.toHaveBeenCalled()
    expect(disk()).toBe('first')
  })
  it('allows a fresh approval after an interrupted apply only when originals are intact', async () => {
    options.config.allowEdits = true
    options.infer = script(change, passed, passed)
    options.approve = async () => {
      controller.abort()
      return true
    }
    await expect(runRsiLoop(options)).rejects.toThrow()
    const path = join(home, 'rsi-runs', 'task.json')
    const state = JSON.parse(readFileSync(path, 'utf8'))
    state.applying = true
    writeFileSync(path, JSON.stringify(state))
    const approve = vi.fn(async () => true)
    const next = { ...options, resume: true, signal: new AbortController().signal, approve }
    writeFileSync(file, 'not rolled back')
    await expect(runRsiLoop(next)).rejects.toThrow()
    expect(approve).not.toHaveBeenCalled()
    writeFileSync(file, 'first')
    expect((await runRsiLoop(next)).completed).toBe(true)
    expect(approve).toHaveBeenCalledOnce()
    expect(disk()).toBe('last')
  })
})

describe('Learning and strategy promotion', () => {
  const lesson = {
    title: 'Improve demo',
    skill: 'Check the original',
    workflow: ['Search for terminology']
  }
  const strategy = {
    guidance: 'Cover boundary cases.',
    steps: ['Check the input.'],
    toolOrder: ['read', 'search']
  }
  it('distills only verified results, judges blind on held-out tasks and uses the active strategy on a new task', async () => {
    options.config = defaultRsiConfig()
    options.infer = async (req) => {
      requests.push(req)
      const data = JSON.parse(req.prompt)
      const reply = {
        propose: answer,
        evaluate: passed,
        verify: passed,
        reflect: { lesson, strategy },
        trial: { answer: data.strategy ? 'new' : 'old' },
        compare: { winner: data.A === 'new' ? 'A' : 'B' }
      }[req.role]
      return { text: JSON.stringify(reply) }
    }
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.progress.learned).toBe(true)
    expect(result.progress.evolution).toEqual({ wins: 3, losses: 0, ties: 0, accepted: true })
    const trials = requests.filter((r) => r.role === 'trial')
    expect(trials).toHaveLength(6)
    for (const trial of trials) {
      expect(trial.prompt).not.toContain('rubric')
      expect(trial.prompt).not.toContain(options.objective)
    }
    const comparisons = requests.filter((r) => r.role === 'compare')
    expect(comparisons).toHaveLength(3)
    for (const req of comparisons)
      expect(Object.keys(JSON.parse(req.prompt)).sort()).toEqual(['A', 'B', 'rubric', 'task'])
    requests = []
    options.config.learn = false
    options.config.evolve = false
    options.infer = script(
      {
        actions: [
          { op: 'search', query: 'first' },
          { op: 'read', path: 'demo.txt' }
        ]
      },
      answer,
      passed,
      passed
    )
    await runRsiLoop({ ...options, id: 'next' })
    const first = JSON.parse(requests[0].prompt)
    expect(first.strategy).toEqual(strategy)
    expect(first.experiences).toContain(lesson.skill)
    expect(JSON.parse(requests[1].prompt).observations[0]).toMatch(/^read /)
  })
  it('preserves a verified result when optional learning fails; disabling skips all reflection', async () => {
    options.config = defaultRsiConfig()
    options.infer = script(answer, passed, passed, 'not-json')
    const result = await runRsiLoop(options)
    expect(result.completed).toBe(true)
    expect(result.text).toContain(answer.answer)
    expect(result.progress.evolution).toBeUndefined()
    const lib = new RsiLearning(home, workspace)
    lib.library('disable')
    options.infer = script(answer, passed, passed)
    expect((await runRsiLoop({ ...options, id: 'other' })).completed).toBe(true)
    expect(requests.filter((r) => r.role === 'reflect')).toHaveLength(1)
  })
})
