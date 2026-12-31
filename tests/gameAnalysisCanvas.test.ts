import { describe, it, expect } from 'vitest'
import { cloneGraphDocument, createNodeFromType, type GraphDocument } from '../src/shared/graph'
import { simulateEconomy } from '../src/shared/gameAssets/economy/experiment'
import { parseEconomyModel } from '../src/shared/gameAssets/economy/node'
import { linkedNumerical, numericalInput } from '../src/shared/gameAssets/simulation/node'
import { linkedBuild, buildInput } from '../src/shared/gameAssets/build/node'
import { recognizeGame } from '../src/shared/gameAssets/analysis/catalog'
import { createModels } from '../src/shared/gameAssets/analysis/models'
import {
  appendProject,
  projectNodes
} from '../src/renderer/src/components/dive/machinations/analysis/projectNodes'
import { graphEditorHosts } from '../src/renderer/src/features/graph/model/graphEditorHosts'
import { appendSubgraph } from '../src/renderer/src/features/graph/model/appendSubgraph'
import { useEditorKernel } from '../src/renderer/src/editor/kernel'
import { useGraphCommands } from '../src/renderer/src/graph/useGraphCommands'

describe('analysis project publishing', () => {
  it.each(['Slay the Spire', '节奏大师'])(
    'creates independent linked nodes and one undo entry for %s',
    async (title) => {
      const hostId = 'host-' + title
      const m = createModels(recognizeGame(title, 'zh'), 'zh')
      const prior = createNodeFromType('game.numerical', { x: 50, y: 16 }, { title: 'Unchanged' })
      let graph: GraphDocument = { nodes: [prior], edges: [], viewport: { x: 10, y: 20, zoom: 1 } }
      const snapshot = () => cloneGraphDocument(graph)
      const lookup = (id: string) => graph.nodes.find((n) => n.id === id) ?? null
      const { recordGraphChange } = useGraphCommands({
        scope: () => hostId,
        buildSnapshot: snapshot,
        applySnapshot: (s) => {
          graph = cloneGraphDocument(s)
        }
      })
      const unregister = graphEditorHosts.register(hostId, {
        getNode: lookup,
        getDocument: snapshot,
        updateNode: () => {},
        setNodeAsset: () => {},
        flush: async () => {},
        appendSubgraph: (part) => appendSubgraph(graph, part, snapshot, recordGraphChange)
      })
      const kernel = useEditorKernel()
      try {
        const before = snapshot()
        expect(appendProject(hostId, prior.id, m)).toBe(true)
        const after = snapshot()
        expect(after.nodes[0]).toEqual(before.nodes[0])
        expect(after.nodes.length).toBe(m.build ? 4 : 3)
        expect(after.edges.length).toBe(m.build ? 3 : 1)
        const last = graph.nodes.at(-1)!
        const loadout = linkedBuild(last.id, graph.edges, lookup)
        const numbers = linkedNumerical(last.id, graph.edges, lookup)
        expect(numbers?.id).not.toBe(prior.id)
        if (m.build) expect(linkedNumerical(loadout!.id, graph.edges, lookup)?.id).toBe(numbers?.id)
        const result = simulateEconomy(parseEconomyModel(last.params.gameEconomyModelJson), {
          numerical: numericalInput(numbers),
          build: buildInput(loadout)
        })
        expect(result.simulation?.sources.numerical).toBe('linked')
        expect(result.simulation?.sources.build).toBe(m.build ? 'linked' : undefined)
        expect(appendProject('wrong-host', prior.id, m)).toBe(false)
        const malformed = projectNodes(m, prior, graph.nodes)
        malformed.edges[0]!.targetPort = 'bad-port'
        expect(appendSubgraph(graph, malformed, snapshot, recordGraphChange)).toBe(false)
        expect(snapshot()).toEqual(after)
        await kernel.commands.undo()
        expect(snapshot()).toEqual(before)
        expect(kernel.commands.canUndo.value).toBe(false)
        await kernel.commands.redo()
        expect(snapshot()).toEqual(after)
        expect(appendProject(hostId, prior.id, m)).toBe(true)
        expect(graph.nodes.at(-1)!.position.y).toBeGreaterThan(last.position.y)
        expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length)
      } finally {
        unregister()
        kernel.reset()
      }
    }
  )
})
