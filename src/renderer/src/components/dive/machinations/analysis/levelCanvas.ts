import type { GraphNode, GraphEdge } from '@shared/graph/types'
import type { Lang } from '@shared/gameAssets/analysis/contract'
import { createAnalysis } from '@shared/gameAssets/analysis/project'
import { recognizeGame } from '@shared/gameAssets/analysis/catalog'
import { fromDocuments } from '@shared/gameAssets/analysis/native'
import { validateLevels } from '@shared/gameAssets/levels/validate'
import { linkedBuild, buildInput } from '@shared/gameAssets/build/node'
import { parseEconomyModel } from '@shared/gameAssets/economy/node'
import { linkedNumerical, numericalInput } from '@shared/gameAssets/simulation/node'

/** Only follow typed wires. Do not borrow another model on a shared canvas. */
export function levelCanvasProject(
  id: string,
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  lang: Lang
) {
  const index = new Map(nodes.map((n) => [n.id, n]))
  const find = (key: string) => index.get(key)
  const origin = find(id)
  function downstream(n: GraphNode, type: string, port: string) {
    const targets = edges.filter(
      (e) =>
        e.source === n.id &&
        (!e.sourcePort || e.sourcePort === 'out-text') &&
        (e.targetPort === port || (!e.targetPort && port === 'in')) &&
        find(e.target)?.typeId === type
    )
    return targets.length === 1 ? find(targets[0]!.target) : undefined
  }
  const loop =
    origin?.typeId === 'game.economyModel'
      ? origin
      : origin?.typeId === 'game.economy'
        ? downstream(origin, 'game.economyModel', 'in')
        : undefined
  let build = origin?.typeId === 'game.build' ? origin : loop && linkedBuild(loop.id, edges, find)
  const direct = loop && linkedNumerical(loop.id, edges, find)
  const numbers =
    origin?.typeId === 'game.numerical'
      ? origin
      : (direct ?? (build && linkedNumerical(build.id, edges, find)))
  if (!numbers) return
  if (origin === numbers) build = downstream(numbers, 'game.build', 'in-numerical')
  const connected = build && linkedNumerical(build.id, edges, find)
  if (connected && connected.id !== numbers.id) throw new Error('Conflicting numerical inputs')
  const numeric = numericalInput(numbers)!
  const doc = buildInput(build)
  const linked = loop ?? downstream(numbers, 'game.economyModel', 'in-numerical')
  const econ =
    linked &&
    linkedBuild(linked.id, edges, find)?.id === build?.id &&
    linked.params.gameEconomyModelJson
      ? parseEconomyModel(linked.params.gameEconomyModelJson)
      : undefined
  const p = fromDocuments(
    createAnalysis(recognizeGame(numeric.title || numbers.title || numbers.id, lang), lang),
    numeric,
    doc,
    econ
  )
  if (numbers.params.gameLevelsJson) {
    const data = JSON.parse(numbers.params.gameLevelsJson)
    validateLevels(data)
    p.levels = data
  }
  return p
}
