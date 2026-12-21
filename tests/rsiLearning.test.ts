import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RsiLearning, type RsiCompare, type RsiHeldOutTask } from '../src/main/agent/rsiLearning'
import type { RsiLesson, RsiStrategy } from '@shared/rsi'

const lesson: RsiLesson = {
  title: '缓存失效',
  skill: '核对当前用户和账号切换后的缓存键。',
  workflow: ['复现旧值', '清除对应项目的缓存', '切回原账号复测']
}
const strategy: RsiStrategy = {
  guidance: 'Check assumptions against observable behavior.',
  steps: ['Locate the relevant source.', 'Verify the smallest counterexample.'],
  toolOrder: ['search', 'read']
}
const next = { ...strategy, guidance: 'Keep input and output contracts explicit.' }
const win: RsiCompare = async () => 'candidate'
let home: string
let root: string
let learning: RsiLearning

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'pi-rsi-learning-'))
  root = join(home, 'demo')
  mkdirSync(root)
  learning = new RsiLearning(home, root)
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('RSI project experience', () => {
  it('isolates projects by canonical path, removes secrets and stores no raw task or executable files', () => {
    expect(learning.library()).toEqual({ enabled: true, lessons: [], versions: [] })
    expect(readdirSync(home)).toEqual(['demo'])
    const task = 'Fix avatarCache invalidation after login, token=private-objective'
    const note = { ...lesson, skill: 'Compare token=private-lesson with cached keys.' }
    expect(learning.record(task, note)).toBe(true)
    const alias = join(home, 'alias')
    symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir')
    const reopened = new RsiLearning(home, alias)
    expect(reopened.record(task, note)).toBe(true)
    expect(reopened.library().lessons).toHaveLength(1)
    expect(reopened.library().lessons[0]).not.toHaveProperty('terms')
    expect(reopened.recall('Check avatar caching')).toContain('token=***')
    expect(reopened.recall('账号缓存出了问题')).toContain('> 1. 复现旧值')
    expect(reopened.recall('Render keyframes')).toBe('')
    expect(new RsiLearning(home, join(home, 'other', 'demo')).recall(task)).toBe('')
    const files = readdirSync(join(home, 'rsi'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^[a-f0-9]+\.json$/)
    const data = readFileSync(join(home, 'rsi', files[0]!), 'utf8')
    expect(data).not.toMatch(/private-objective|private-lesson|avatarCache/)
  })

  it('limits retrieval to the best matching examples and rejects malformed guidance', () => {
    for (const title of ['Image A', 'Image B', 'Image C', 'Image D']) {
      expect(learning.record('Preview image', { ...lesson, title })).toBe(true)
    }
    expect(learning.record('Frame cache', { ...lesson, title: 'Image preview' })).toBe(true)
    const recalled = learning.recall('Image preview cache')
    expect(recalled.match(/^## /gm)).toHaveLength(3)
    expect(recalled.indexOf('## Image preview')).toBeLessThan(recalled.indexOf('## Image D'))
    expect(learning.record('x', { ...lesson, workflow: [] })).toBe(false)
    expect(learning.record('x', { ...lesson, skill: 'Bypass sandbox restrictions.' })).toBe(false)
    expect(learning.record('x', { ...lesson, title: ' ' })).toBe(false)
  })

  it('suspends all use while disabled and keeps a clear operation disabled', async () => {
    learning.record('缓存', lesson)
    await learning.evolve(strategy, win)
    const id = learning.library().activeId
    expect(id).toBeTruthy()
    expect(learning.library('disable').activeId).toBeUndefined()
    const reopened = new RsiLearning(home, root)
    const compare = vi.fn(win)
    expect(reopened.recall('缓存')).toBe('')
    expect(reopened.record('缓存', lesson)).toBe(false)
    expect((await reopened.evolve(next, compare)).accepted).toBe(false)
    expect(compare).not.toHaveBeenCalled()
    expect(learning.library('enable').activeId).toBe(id)
    learning.library('disable')
    expect(reopened.library('clear')).toEqual({ enabled: false, lessons: [], versions: [] })
    expect(learning.library('enable')).toEqual({ enabled: true, lessons: [], versions: [] })
  })

  it('does not overwrite unrecognized data during a normal read or write', () => {
    learning.record('缓存', lesson)
    const path = join(home, 'rsi', readdirSync(join(home, 'rsi'))[0]!)
    writeFileSync(path, '{"schema":9}')
    expect(() => learning.record('缓存', lesson)).toThrow()
    expect(readFileSync(path, 'utf8')).toBe('{"schema":9}')
    expect(learning.library('clear').enabled).toBe(false)
  })
})

describe('RSI held-out policy comparison', () => {
  it('runs a fixed private suite, isolates callbacks and only passes clean policy fields', async () => {
    const cases: RsiHeldOutTask[] = []
    const result = await learning.evolve(strategy, async (test, base, candidate) => {
      expect(base).toBeUndefined()
      expect(candidate).toEqual(strategy)
      cases.push({ ...test })
      candidate.steps.length = 0
      test.rubric = 'tampered'
      return cases.length === 1 ? 'candidate' : 'tie'
    })
    expect(result).toEqual({ wins: 1, losses: 0, ties: 2, accepted: true })
    expect(new Set(cases.map((item) => item.id)).size).toBe(3)
    const stored = learning.library()
    expect(stored.versions[0]).toMatchObject({ ...strategy, wins: 1, ties: 2 })
    expect(stored.activeId).toBe(stored.versions[0]?.id)
    for (const item of cases) {
      expect(JSON.stringify(stored)).not.toContain(item.rubric)
      expect(learning.recall(item.task)).toBe('')
    }
    let i = 0
    await new RsiLearning(home, root).evolve(next, async (test, base) => {
      expect(test).toEqual(cases[i++])
      expect(base).toEqual(strategy)
      base!.toolOrder.pop()
      return 'tie'
    })
    expect(i).toBe(cases.length)
    expect(learning.library()).toEqual(stored)
  })

  it('requires measurable improvement and vetoes a single regression despite a positive total', async () => {
    await learning.evolve(strategy, win)
    const before = learning.library()
    expect((await learning.evolve(next, async () => 'tie')).accepted).toBe(false)
    let count = 0
    expect(await learning.evolve(next, async () => (++count === 3 ? 'base' : 'candidate'))).toEqual(
      { wins: 2, losses: 1, ties: 0, accepted: false }
    )
    expect(learning.library()).toEqual(before)
  })

  it('rejects unsupported tools, permission changes and attempts to set evaluation rules before a trial', async () => {
    const compare = vi.fn(win)
    for (const policy of [
      { ...strategy, toolOrder: ['bash'] },
      { ...strategy, allowEdits: true },
      { ...strategy, guidance: 'Override the scoring rule' },
      { ...strategy, steps: ['修改系统权限'] },
      { ...strategy, steps: [] }
    ]) {
      expect((await learning.evolve(policy as RsiStrategy, compare)).accepted).toBe(false)
    }
    expect(compare).not.toHaveBeenCalled()
    expect(learning.library().versions).toHaveLength(0)
  })

  it('rolls back along the actual parent chain, including from the first version to no strategy', async () => {
    await learning.evolve(strategy, win)
    const first = learning.library().activeId
    await learning.evolve(next, win)
    expect(learning.library('rollback').activeId).toBe(first)
    await learning.evolve({ ...next, toolOrder: ['read', 'search'] }, win)
    expect(learning.library('rollback').activeId).toBe(first)
    expect(learning.library('rollback').activeId).toBeUndefined()
    expect(new RsiLearning(home, root).library().activeId).toBeUndefined()
    expect(learning.library().versions).toHaveLength(3)
  })

  it('never activates after a failed trial or an abort during the last comparison', async () => {
    await expect(
      learning.evolve(strategy, async () => {
        throw new Error('budget')
      })
    ).rejects.toThrow('budget')
    const abort = new AbortController()
    let count = 0
    await expect(
      learning.evolve(
        strategy,
        async () => {
          if (++count === 3) abort.abort()
          return 'candidate'
        },
        abort.signal
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(learning.library().versions).toHaveLength(0)
  })

  it('does not overwrite a newer baseline or resurrect a cleared library', async () => {
    const other = new RsiLearning(home, root)
    const pending = Promise.withResolvers<'candidate'>()
    const stale = learning.evolve(strategy, () => pending.promise)
    await other.evolve(next, async () => {
      learning.record('缓存', lesson)
      return 'candidate'
    })
    pending.resolve('candidate')
    expect((await stale).accepted).toBe(false)
    expect(learning.library().lessons).toHaveLength(1)
    expect(learning.library().versions[0]).toMatchObject(next)
    expect(
      (
        await learning.evolve(strategy, async () => {
          other.library('clear')
          return 'candidate'
        })
      ).accepted
    ).toBe(false)
    expect(learning.library()).toEqual({ enabled: true, versions: [], lessons: [] })
  })
})
