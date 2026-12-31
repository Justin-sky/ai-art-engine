import { recognizeGame } from './catalog'
import type { Genre, Lang } from './contract'
import { createAnalysis, getFrame, opponentBindings, type AnalysisProject } from './project'
import { fromDocuments } from './native'
import { ensure } from '../simulation/numeric'

/** A reopened document no longer has the scanner's transient WeakMap. Reuse the
 * selected native models instead of falling back to templates or scanning again. */
export function reclassify(p: AnalysisProject, genre: Genre, lang: Lang): AnalysisProject {
  const profile = recognizeGame(p.profile.title, lang, '', [genre])
  const manifest = p.inventory?.adapter?.manifest
  if (!p.modelFiles?.length && !manifest?.models)
    return { ...createAnalysis(profile, lang, p.inventory), levels: p.levels }
  const base = createAnalysis(profile, lang)
  const model = fromDocuments(base, p.numerical, p.build, p.economy)
  const next: AnalysisProject = {
    ...p,
    profile,
    lang,
    worldKind: model.worldKind,
    world: model.world,
    bindings: { ...model.bindings, ...manifest?.worldBindings },
    opponentBindings: undefined
  }
  if (manifest?.opponentBindings) {
    ensure(
      ['battle', 'cards'].includes(next.worldKind),
      'Unsupported opponentBindings · ' + next.worldKind
    )
    next.opponentBindings = { ...opponentBindings(next), ...manifest.opponentBindings }
  }
  getFrame(next)
  return next
}
