import type { AnalysisProject } from '../analysis/project'
import { draftLimits, validateDraft } from '../draft/validate'
import { intlDraftSource } from './draftSource'

export { restoreIntlSurprises } from './draftSource'

/** Standalone entry for project migration, CLI and regression fixtures.
 * The generic registry injects these same services when resolving a level set. */
export function intlDraft(p: AnalysisProject) {
  return intlDraftSource(p, { draftLimits, validateDraft })
}
