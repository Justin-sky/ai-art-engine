import type { LevelMap, LevelSet } from './types'

/** Static four-neighbour shortest path. Movement rules are deliberately explicit. */
export function gridPath({ rows }: LevelMap) {
  const width = rows[0]!.length
  const cells = rows.join('')
  const start = cells.indexOf('S'),
    end = cells.indexOf('E')
  if (start < 0 || end < 0) return []
  const queue = [start]
  const prev = new Int32Array(cells.length).fill(-1)
  prev[start] = start
  for (let i = 0; i < queue.length; i++) {
    const v = queue[i]!
    if (v === end) {
      const path = [end]
      while (path.at(-1) !== start) path.push(prev[path.at(-1)!]!)
      return path.reverse()
    }
    for (const n of [v - width, v + width, v % width ? v - 1 : -1, (v + 1) % width ? v + 1 : -1]) {
      if (prev[n] !== -1 || cells[n] === '#') continue
      prev[n] = v
      queue.push(n)
    }
  }
  return []
}
export type IssueCode =
  | 'missing'
  | 'duplicate'
  | 'ambiguous'
  | 'blocked'
  | 'reused'
  | 'jump'
  | 'mismatch'
  | 'wall'
  | 'adapter'
  | 'negative'
  | 'order'
export interface LevelIssue {
  at: number
  code: IssueCode
  detail: string
}
export function inspectLevels(data: LevelSet, jump = 50) {
  const levels = data.levels
  const byId = new Map<string, number[]>()
  const chapters = new Map<string, number[]>()
  const next = levels.map(() => [] as number[])
  const prev = levels.map(() => [] as number[])
  const pending = levels.map(() => 0)
  const sameSeries = new Map<string, number[]>()
  const issues: LevelIssue[] = []
  function issue(at: number, code: IssueCode, detail = '') {
    issues.push({ at, code, detail })
  }
  function add(map: Map<string, number[]>, key: string, i: number) {
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(i)
  }
  levels.forEach((l, i) => {
    add(byId, l.id, i)
    add(chapters, l.chapter ?? '', i)
    for (const detail of l.warnings ?? []) issue(i, 'adapter', detail)
    if (l.events?.length) {
      if (l.events.length > 1) add(sameSeries, JSON.stringify(l.events.map((e) => e.id)), i)
      if (l.waveCount !== undefined && l.waveCount !== l.events.length)
        issue(i, 'mismatch', l.waveCount + ' / ' + l.events.length)
      let last = -Infinity
      for (const e of l.events)
        if (e.time !== undefined) {
          if (e.time < last) {
            issue(i, 'order', e.id)
            break
          }
          last = e.time
        }
    } else if (l.events && l.waveCount) issue(i, 'mismatch', l.waveCount + ' / 0')
    if ([l.power, l.hp, l.unlock].some((v) => v !== undefined && v < 0)) issue(i, 'negative')
    if (l.map && !gridPath(l.map).length) issue(i, 'wall')
  })
  for (const group of sameSeries.values())
    if (group.length > 1) {
      for (const i of group) issue(i, 'reused', levels[group[0] === i ? group[1]! : group[0]!]!.id)
    }
  levels.forEach((l, i) => {
    if (byId.get(l.id)!.length > 1) issue(i, 'duplicate', l.id)
    for (const key of new Set(l.requires)) {
      const entries = byId.get(key)
      pending[i]!++
      if (entries?.length !== 1) {
        issue(i, entries ? 'ambiguous' : 'missing', key)
        continue
      }
      const p = entries[0]!
      prev[i]!.push(p)
      next[p]!.push(i)
      const from = levels[p]!.power
      if (from !== undefined && from > 0 && l.power !== undefined) {
        const change = (100 * (l.power - from)) / from
        if (change >= jump)
          issue(i, 'jump', key + ' → ' + l.id + '  +' + Number(change.toFixed(1)) + '%')
      }
    }
  })
  // All explicit prerequisites must be satisfied. An absent key never opens a path.
  const queue = pending.flatMap((n, i) => (n ? [] : [i]))
  for (let i = 0; i < queue.length; i++)
    for (const v of next[queue[i]!]!) if (--pending[v] === 0) queue.push(v)
  pending.forEach((n, i) => {
    if (n && n === prev[i]!.filter((p) => pending[p]).length) issue(i, 'blocked')
  })
  issues.sort((a, b) => a.at - b.at)
  return { byId, chapters, prev, next, issues }
}
