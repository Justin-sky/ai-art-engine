import { describe, expect, it } from 'vitest'
import type { Inventory } from '@shared/gameAssets/analysis/repository'
import {
  findFacts,
  summarizeInventory,
  distribution
} from '@renderer/components/dive/machinations/analysis/RepositoryIndex'
import {
  eventHistogram,
  eventWindow,
  frameForEvent,
  groupNotes,
  lastAt,
  ratio,
  worldProjection
} from '@renderer/components/dive/machinations/analysis/WorldTimeline'

describe('world playback', () => {
  it('keeps every verdict for simultaneous notes on the same rhythm lane', () => {
    const notes = [
      { tick: 6, lane: 1 },
      { tick: 3, lane: 0 },
      { tick: 3, lane: 0 },
      { tick: 3, lane: 0 }
    ]
    const events = ['hit', 'miss', 'hit'].map((type) => ({ tick: 3, source: 'lane0', type }))
    const [chord, next] = groupNotes(notes, events)
    expect(chord?.count).toBe(3)
    expect(chord?.outcomes).toEqual(
      new Map([
        ['hit', 2],
        ['miss', 1]
      ])
    )
    expect(next?.tick).toBe(6)
    expect(next?.outcomes.size).toBe(0)
  })
  it('navigates same-tick events in stable order and selects a frame after each edit', () => {
    const events = [1, 1, 1, 3, 7, 7, 8].map((tick) => ({ tick }))
    expect(lastAt(events, 0)).toBe(-1)
    expect(lastAt(events, 1)).toBe(2)
    expect(lastAt(events, 6)).toBe(3)
    expect(lastAt(events, 8)).toBe(6)
    const frames = [0, 2, 4, 6, 8].map((tick) => ({ tick }))
    expect(frameForEvent(frames, 3)).toBe(2)
    expect(frameForEvent(frames, 4)).toBe(2)
    expect(frameForEvent(frames, 900)).toBe(4)
    expect(frameForEvent([], 1)).toBe(-1)
  })

  it('keeps an exact event count with a bounded histogram and visible window', () => {
    const events = Array.from({ length: 60001 }, (_, i) => ({ tick: Math.floor(i / 100) }))
    const bins = eventHistogram(events, 600)
    expect(bins.length).toBe(96)
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(events.length)
    expect(bins[0]!.first).toBe(0)
    expect(bins.at(-1)!.count).toBeGreaterThan(0)
    expect(eventWindow(events, 0)[0]?.index).toBe(0)
    expect(eventWindow(events, 28000)).toHaveLength(9)
    expect(eventWindow(events, events.length - 1).at(-1)?.index).toBe(events.length - 1)
    expect(eventWindow([], -1)).toEqual([])
  })

  it('fits wide, tall and square arenas without distorting a radius', () => {
    for (const [width, height] of [
      [2048, 24],
      [64, 2048],
      [512, 512]
    ] as const) {
      const map = worldProjection(width, height)
      expect(map.x(width)).toBeLessThanOrEqual(760)
      expect(map.y(height)).toBeLessThanOrEqual(360)
      expect(map.x(3) - map.x(0)).toBeCloseTo(map.y(3) - map.y(0))
      expect(map.x(width / 2)).toBeCloseTo(400)
      expect(map.y(height / 2)).toBeCloseTo(200)
    }
    expect(ratio(-3, 10)).toBe(0)
    expect(ratio(8, 0)).toBe(0)
    expect(ratio(125, 100)).toBe(1)
  })
})

describe('repository inventory view', () => {
  it('keeps original fact indices across filters and charts a 200,000-value inventory', () => {
    const data: Inventory = {
      root: 'example',
      bytes: 3000000,
      omitted: 0,
      files: [
        { path: 'stats/value.json', status: 'read', count: 199999, unresolved: 1 },
        { path: 'rules/extra.ts', status: 'read', count: 1, unresolved: 0 },
        { path: 'broken.csv', status: 'error', count: 0, unresolved: 3 }
      ],
      facts: Array.from({ length: 200000 }, (_, i) => ({
        file: i === 199999 ? 1 : 0,
        field: i % 2 ? 'cost' : 'health',
        value: i,
        path: 'items[' + i + ']',
        candidate: i === 199999
      }))
    }
    const { paths, top, unresolved, statuses } = summarizeInventory(data)
    expect(unresolved).toBe(4)
    expect(statuses.error).toBe(1)
    expect(top[0]?.count).toBe(100000)
    const links = new Map([[199999, ['input.cost']]])
    expect(findFacts(data, paths, 'candidate', links, 'EXTRA')).toEqual([199999])
    expect(findFacts(data, paths, 'mapped', links, '')).toEqual([199999])
    const hits = findFacts(data, paths, 'unmapped', links, '', 0, 'health')
    const chart = distribution(data, hits)!
    expect(chart.min).toBe(0)
    expect(chart.max).toBe(199998)
    expect(chart.mean).toBe(99999)
    expect(chart.bins.reduce((a, b) => a + b, 0)).toBe(100000)
    expect(distribution(data, [0])?.bins).toEqual([1])
    data.facts[0]!.value = -Number.MAX_VALUE
    data.facts[1]!.value = Number.MAX_VALUE
    const extremes = distribution(data, [0, 1])!
    expect(extremes.mean).toBe(0)
    expect(extremes.bins[0]).toBe(1)
    expect(extremes.bins.at(-1)).toBe(1)
  })
})
