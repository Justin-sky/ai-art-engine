import { createNodeFromType, getNodeType, type GraphEdge, type GraphNode } from '@shared/graph'
import type { AnalysisModels } from '@shared/gameAssets/analysis/contract'
import { numericalPatch } from '@shared/gameAssets/simulation/node'
import { buildPatch } from '@shared/gameAssets/build/node'
import { economyModelPatch } from '@shared/gameAssets/economy/node'
import { assertNumerical } from '@shared/gameAssets/simulation/numeric'
import { assertPlan } from '@shared/gameAssets/economy/plan'
import { resolveSources } from '@shared/gameAssets/simulation/validate'
import { assertBuild, validateBindings } from '@shared/gameAssets/build/kernel'
import { graphEditorHosts } from '@renderer/features/graph/model/graphEditorHosts'
import { validateLevels } from '@shared/gameAssets/levels/validate'

/** Build and validate all documents before requesting one edit from the canvas. */
export function projectNodes(m: AnalysisModels, origin: GraphNode, existing: readonly GraphNode[]) {
  const { numerical, build, economy } = m
  assertNumerical(numerical)
  if (m.levels) validateLevels(m.levels)
  if (build) {
    assertBuild(build)
    validateBindings(build, numerical)
  }
  assertPlan(economy)
  if (economy.simulation) resolveSources(economy.simulation, { numerical, build })
  const x = origin.position.x
  const y =
    existing.reduce(
      (bottom, n) =>
        Math.max(
          bottom,
          n.position.y + (n.size?.h ?? getNodeType(n.typeId)?.defaultSize?.h ?? 240)
        ),
      origin.position.y
    ) + 110
  const numbers = createNodeFromType(
    'game.numerical',
    { x, y },
    {
      params: {
        ...numericalPatch(numerical),
        ...(m.levels ? { gameLevelsJson: JSON.stringify(m.levels) } : {})
      },
      title: numerical.title
    }
  )
  const lineup =
    build &&
    createNodeFromType(
      'game.build',
      { x: x + 360, y: y + 230 },
      { params: buildPatch(build), title: build.title }
    )
  const loop = createNodeFromType(
    'game.economyModel',
    { x: x + (lineup ? 720 : 360), y },
    { params: economyModelPatch(economy), title: economy.title }
  )
  const nodes = lineup ? [numbers, lineup, loop] : [numbers, loop]
  function edge(a: GraphNode, b: GraphNode, targetPort: string): GraphEdge {
    return {
      id: 'edge-' + crypto.randomUUID(),
      source: a.id,
      target: b.id,
      sourcePort: 'out-text',
      targetPort
    }
  }
  const edges = [edge(numbers, loop, 'in-numerical')]
  if (lineup) edges.push(edge(numbers, lineup, 'in-numerical'), edge(lineup, loop, 'in-build'))
  return { nodes, edges }
}

export function appendProject(hostId: string, nodeId: string, m: AnalysisModels) {
  const host = graphEditorHosts.get(hostId)
  const origin = host?.getNode(nodeId)
  if (!origin || !host?.appendSubgraph) return false
  return host.appendSubgraph(projectNodes(m, origin, graphEditorHosts.listNodes(hostId)))
}
