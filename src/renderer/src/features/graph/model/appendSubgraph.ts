import {
  canConnectNodes,
  findInPort,
  findOutPort,
  getNodeType,
  type GraphDocument
} from '@shared/graph'

export type Subgraph = Pick<GraphDocument, 'nodes' | 'edges'>

/** Validate the whole disconnected fragment before changing any live graph references. */
export function appendSubgraph(
  graph: GraphDocument,
  fragment: Subgraph,
  snapshot: () => GraphDocument,
  record: (label: string, before: GraphDocument) => void
) {
  const { nodes, edges } = fragment
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edgeIds = new Set(edges.map((e) => e.id))
  if (
    !nodes.length ||
    byId.size !== nodes.length ||
    edgeIds.size !== edges.length ||
    nodes.some((n) => !n.id || !getNodeType(n.typeId)) ||
    graph.nodes.some((n) => byId.has(n.id)) ||
    graph.edges.some((e) => edgeIds.has(e.id))
  )
    return false
  const occupied = new Set<string>()
  for (const edge of edges) {
    const source = byId.get(edge.source),
      target = byId.get(edge.target)
    if (!edge.id || !source || !target || !findOutPort(source, edge.sourcePort)) return false
    const input = findInPort(target, edge.targetPort)
    if (!input || !canConnectNodes(source, target, edge)) return false
    const port = target.id + '#' + input.id
    if (!input.multiple && occupied.has(port)) return false
    occupied.add(port)
  }
  const before = snapshot()
  graph.nodes.push(...nodes)
  graph.edges.push(...edges)
  record('append-subgraph', before)
  return true
}
