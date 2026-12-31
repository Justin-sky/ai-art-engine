import type { AnalysisProject } from '../analysis/project'
import { draftLimits, validateDraft } from '../draft/validate'
import { playAdapters } from '../adapters/play'
import { duelLevels } from './trials'
import { guessLevelColumns, mapLevelTable, numericLevelTable } from './importer'
import { validateLevels } from './validate'

/** Prefer explicit data. Never turn a combat model into imported production levels. */
export async function resolveLevels(p: AnalysisProject) {
  if (p.levels) {
    validateLevels(p.levels)
    return p.levels
  }
  for (const adapter of playAdapters) {
    const levels = await adapter.levels?.(p)
    if (!levels) continue
    // A partial or incompatible optional pool must not hide the stage list.
    try {
      const draft = await adapter.draft?.(p, { draftLimits, validateDraft })
      if (draft) levels.draft = draft
    } catch (e) {
      ;(levels.notes ??= []).push('draft@1 · ' + String(e).slice(0, 1800))
    }
    validateLevels(levels)
    return levels
  }
  const stageName = /(?:^|[\/ _.\\-])(?:stages?|levels?|missions?)(?:config|s|[\/ _.\\-]|$)|关卡/i // cjk-ok
  const candidates = p.numerical.tables
    .filter(
      (t) =>
        t.rows.length &&
        t.rows.length <= 20000 &&
        stageName.test([t.id, t.name, t.source].join(' '))
    )
    .map(numericLevelTable)
    .map((table) => ({ table, mapping: guessLevelColumns(table) }))
    .filter(
      ({ mapping: m }) =>
        m.id && (m.requires || m.waveCount || m.power || m.unlock || m.chapter || m.events)
    )
  if (candidates.length === 1) {
    const { table, mapping } = candidates[0]!
    return mapLevelTable(table, mapping)
  }
  if (candidates.length > 1) return
  const duels = duelLevels(p)
  if (duels?.levels.length) {
    validateLevels(duels)
    return duels
  }
  return undefined
}
