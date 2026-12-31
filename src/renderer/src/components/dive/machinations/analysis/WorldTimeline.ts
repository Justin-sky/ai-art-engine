type Timed = { tick: number }

/** The last known state at a cursor. Equal-tick events retain engine order. */
export function lastAt(rows: readonly Timed[], tick: number) {
  let low = 0
  let high = rows.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (rows[mid]!.tick <= tick) low = mid + 1
    else high = mid
  }
  return low - 1
}

/** Jump to a state that includes an event even if the engine subsampled frames. */
export function frameForEvent(frames: readonly Timed[], tick: number) {
  if (!frames.length) return -1
  const previous = lastAt(frames, tick)
  if (previous >= 0 && frames[previous]!.tick === tick) return previous
  return Math.min(previous + 1, frames.length - 1)
}

export function eventHistogram(events: readonly Timed[], end: number, limit = 96) {
  const count = Math.max(1, Math.min(end + 1, limit))
  const bins = Array.from({ length: count }, () => ({ first: -1, count: 0 }))
  let peak = 1
  for (let i = 0; i < events.length; i++) {
    const pos = (events[i]!.tick / Math.max(1, end)) * (count - 1)
    const bin = bins[Math.min(count - 1, Math.max(0, Math.round(pos)))]!
    if (!bin.count) bin.first = i
    peak = Math.max(peak, ++bin.count)
  }
  return bins.map((bin) => ({ ...bin, height: Math.sqrt(bin.count / peak) }))
}

export function eventWindow<T>(events: readonly T[], selected: number, size = 9) {
  const start = Math.max(0, Math.min(events.length - size, selected - Math.floor(size / 2)))
  return events.slice(start, start + size).map((event, i) => ({ event, index: start + i }))
}

/** Preserve aspect ratio: a circular attack radius must stay circular on screen. */
export function worldProjection(width: number, height: number) {
  const scale = Math.min(720 / Math.max(width, 1), 320 / Math.max(height, 1))
  const w = width * scale
  const h = height * scale
  const left = (800 - w) / 2
  const top = (400 - h) / 2
  const x = (value: number) => left + value * scale
  const y = (value: number) => top + value * scale
  return { left, top, w, h, x, y, scale }
}

export function ratio(value: number, total: number) {
  return total > 0 ? Math.min(1, Math.max(0, value / total)) : 0
}

export function shortNumber(value: number) {
  return Number.isFinite(value) ? Number(value.toFixed(2)).toString() : '—'
}

/** Multiple notes can occupy the same lane and tick with different judgements. */
export function groupNotes(
  notes: readonly (Timed & { lane: number })[],
  events: readonly (Timed & { source?: string; type: string })[]
) {
  const groups = new Map<
    string,
    { tick: number; lane: number; count: number; outcomes: Map<string, number> }
  >()
  for (const { tick, lane } of notes) {
    const id = tick + '/lane' + lane
    const previous = groups.get(id)
    if (previous) previous.count++
    else groups.set(id, { tick, lane, count: 1, outcomes: new Map() })
  }
  for (const event of events) {
    const group = groups.get(event.tick + '/' + event.source)
    if (!group || !['perfect', 'hit', 'miss'].includes(event.type)) continue
    const counts = group.outcomes
    counts.set(event.type, (counts.get(event.type) ?? 0) + 1)
  }
  return [...groups.values()].sort((a, b) => a.tick - b.tick)
}
