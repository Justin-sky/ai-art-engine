import type { AnalysisProject } from '../analysis/project'
import type { DraftConfig } from '../draft/types'
import { compareDraftBattle } from '../intl/draftCampaign'

/** Bridges old campaign-only clients. A level with ordered simulation steps
 * takes precedence over any specialized full-stage runtime. */
export { compareDraftBattle }
export function campaignInfo(project: AnalysisProject, draft?: DraftConfig) {
  const pack = project.intl
  if (!pack || draft?.mode !== 'intl') return
  return {
    count: pack.campaign.stages.length,
    stage: String(pack.settings.stage),
    equipment: (id: string) => /^e\d+$/.test(id)
  }
}
