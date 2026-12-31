import { createHash } from 'node:crypto'
import type { RsiFiles } from './rsiWorkspace'

export const IDLE_BATCHES = 3

type Span = [number, number]
export interface ProposalProgressState {
  idle: number
  seen: string[]
  reads: [string, Span[]][]
}

function fingerprint(...parts: string[]): string {
  return createHash('sha256').update(parts.join('\0')).digest('hex')
}

// Keep only fingerprints and read ranges, independently of the shrinking prompt window.
// A new query, a different action order or a model-written progress note isn't evidence.
export class ProposalProgress {
  idle: number
  private fresh = false
  get hasNewEvidence() {
    return this.fresh
  }
  get hasReads() {
    return this.reads.size > 0
  }
  private readonly seen: Set<string>
  private readonly reads: Map<string, Span[]>

  static valid(saved: ProposalProgressState, turn: number): boolean {
    const isDigest = (value: string) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
    return (
      !!saved &&
      Number.isInteger(saved.idle) &&
      saved.idle >= 0 &&
      saved.idle < turn &&
      saved.idle <= IDLE_BATCHES &&
      Array.isArray(saved.seen) &&
      saved.seen.every(isDigest) &&
      Array.isArray(saved.reads) &&
      saved.reads.every(
        (entry) =>
          Array.isArray(entry) &&
          entry.length === 2 &&
          isDigest(entry[0]) &&
          Array.isArray(entry[1]) &&
          entry[1].every(
            (span, i, spans) =>
              Array.isArray(span) &&
              span.length === 2 &&
              Number.isSafeInteger(span[0]) &&
              Number.isSafeInteger(span[1]) &&
              span[0] >= 0 &&
              span[1] > span[0] &&
              (i === 0 || span[0] > spans[i - 1][1])
          )
      )
    )
  }

  constructor(saved?: ProposalProgressState) {
    this.idle = saved?.idle ?? 0
    this.seen = new Set(saved?.seen)
    this.reads = new Map(saved?.reads)
  }

  snapshot(): ProposalProgressState {
    return { idle: this.idle, seen: [...this.seen], reads: [...this.reads] }
  }

  private record(key: string): void {
    if (!this.seen.has(key)) this.fresh = true
    this.seen.add(key)
  }

  search(hits: string): void {
    for (const hit of hits.split('\n')) {
      // Snippet boundaries may vary with the keyword. Count the source location once.
      const location = /^[^:]+:\d+:/.exec(hit)?.[0] ?? hit.trim()
      if (location) this.record(fingerprint('hit', location))
    }
  }

  read(path: string, source: string, offset: number, length: number): Span[] {
    if (!length) return []
    const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '')
    const key = fingerprint(
      process.platform === 'win32' ? normalized.toLowerCase() : normalized,
      source
    )
    const spans = this.reads.get(key) ?? []
    const end = offset + length
    let cursor = offset
    for (const [start, stop] of spans) {
      if (start >= end) break
      if (start > cursor && source.slice(cursor, start).trim()) this.fresh = true
      cursor = Math.max(cursor, stop)
    }
    if (cursor < end && source.slice(cursor, end).trim()) this.fresh = true
    const merged: Span[] = []
    for (const [start, stop] of [...spans, [offset, end] as Span].sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1)
      if (last && start <= last[1]) last[1] = Math.max(last[1], stop)
      else merged.push([start, stop])
    }
    this.reads.set(key, merged)
    return merged
  }

  settle(before: RsiFiles, after: RsiFiles): void {
    // Only count new net changes. Rewriting the same file or cycling A/B can't keep a task alive.
    if (before !== after) {
      for (const [path, content] of Object.entries(after)) {
        if (before[path] === content) continue
        if (Object.hasOwn(before, path)) this.seen.add(fingerprint('edit', path, before[path]))
        this.record(fingerprint('edit', path, content))
      }
    }
    this.idle = this.fresh ? 0 : this.idle + 1
    this.fresh = false
  }
}
