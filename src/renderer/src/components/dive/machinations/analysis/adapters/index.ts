import type { Component } from 'vue'
import { projectPacks } from '@shared/gameAssets/adapters/projects'
import type { AnalysisProject } from '@shared/gameAssets/analysis/project'
import IntlCampaign from './intl/IntlCampaign.vue'

const panels = [
  {
    enabled: (p: AnalysisProject) => p.build && projectPacks.enabled(p, 'intl'),
    component: IntlCampaign
  }
]
export function campaignPanel(project: AnalysisProject): Component | undefined {
  return panels.find((panel) => panel.enabled(project))?.component
}
