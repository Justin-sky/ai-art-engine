import { relative } from 'node:path'
import {
  canvasAgentLabel,
  manualAgentTask,
  parseCanvasAgentMention
} from '@shared/canvasAgentMention'
import { isDraftAssetId } from '@shared/domain'
import { defErr, defErrSimple, fail, formatBi } from '@shared/errors/appError'
import type { HarnessRunInput } from '@shared/ipc'
import type { McpRequestContext, McpToolCallOutcome } from '@shared/mcpProtocol'
import { sanitizeToolCardValue } from '@shared/piToolCard'
import type { PiAskUserBroker } from './piGovernance'

type Args = Record<string, unknown>

export const invalidCanvasTurn = defErrSimple(
  'agents.canvasScope',
  '请在 Craft 对话中打开当前工程的画布，选择一名本机 Agent 并输入任务。',
  'Open a canvas in this Craft chat’s project and mention one local agent with a task.'
)

/** Only manual, single-turn mentions can opt into a local client. */
export function resolveManualAgentTurn(input: HarnessRunInput) {
  const mention = typeof input.task === 'string' && parseCanvasAgentMention(input.task)
  if (
    (input.workspace !== undefined && typeof input.workspace !== 'string') ||
    !mention ||
    !input.sessionId?.trim() ||
    input.sessionId.trim() === '__default__' ||
    input.mode !== 'craft' ||
    input.botScope !== undefined ||
    input.agentWorkflow ||
    input.workflowNode ||
    input.agents ||
    input.gameDevelopment ||
    input.swarm ||
    input.swarmFollowUp ||
    input.continuation ||
    input.canvasContext ||
    input.rsi ||
    input.rsiBudget ||
    input.persistentMode ||
    input.persistentResume ||
    input.persistentGoalId
  )
    return
  const task = manualAgentTask(mention)
  return task ? { mention, task } : undefined
}

export function resolveCanvasAgentTurn(input: HarnessRunInput, openRoot: string) {
  const target = input.canvasAgent
  const turn = resolveManualAgentTurn(input)
  if (
    !turn ||
    input.projectAgent !== undefined ||
    !target ||
    typeof target.assetId !== 'string' ||
    !target.assetId.trim() ||
    target.assetId !== target.assetId.trim() ||
    ['current', 'active'].includes(target.assetId) ||
    target.projectRoot !== openRoot ||
    (!openRoot && !isDraftAssetId(target.assetId)) ||
    (openRoot && input.workspace && relative(openRoot, input.workspace) !== '')
  )
    return
  return {
    id: turn.mention.id,
    task: turn.task,
    assetId: target.assetId,
    projectRoot: target.projectRoot
  }
}

type Turn = NonNullable<ReturnType<typeof resolveCanvasAgentTurn>>
const invalidTool = defErrSimple(
  'agents.canvasTool',
  '该操作超出当前画布的权限，或缺少有效的节点、连线或任务参数。',
  'This action is outside the current canvas or has invalid node, edge or task arguments.'
)
const declined = defErrSimple(
  'agents.canvasDeclined',
  '本次画布操作未获批准，已停止。',
  'This canvas action was not approved. Stopped.'
)
const editQuestion = defErr(
  'agents.canvasEditQuestion',
  (name: string) => `允许 ${name} 修改当前画布吗？`,
  (name: string) => `Allow ${name} to edit the current canvas?`
)
const runQuestion = defErr(
  'agents.canvasRunQuestion',
  (name: string) => `允许 ${name} 运行指定节点及其上游依赖吗？生成素材可能产生费用。`,
  (name: string) =>
    `Allow ${name} to run these nodes and their dependencies? Generation may incur charges.`
)
const allow = defErrSimple('agents.canvasAllow', '允许一次', 'Allow once')
const allowForChat = defErrSimple(
  'agents.canvasAllowForChat',
  '本次对话始终允许',
  'Always allow in this chat'
)
const reject = defErrSimple('agents.canvasReject', '拒绝', 'Reject')

const nodeFields = ['nodeId', 'typeId', 'title', 'params', 'x', 'y', 'w', 'h', 'locked', 'preset']
const edgeFields = ['fromNodeId', 'toNodeId', 'fromPort', 'toPort']
const editFields: Record<string, string[]> = {
  node_upsert: nodeFields,
  node_add: nodeFields,
  node_update: nodeFields,
  node_delete: ['nodeId'],
  node_select: ['nodeId'],
  apply_preset: ['nodeId', 'preset'],
  edge_connect: edgeFields,
  edge_delete: ['fromNodeId', 'toNodeId'],
  group_add: ['groupId', 'title', 'nodeIds'],
  group_update: ['groupId', 'title', 'nodeIds', 'addNodeIds', 'removeNodeIds'],
  group_delete: ['groupId'],
  auto_layout: []
}
const nonempty = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const record = (value: unknown): value is Args =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const ids = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every(nonempty)

// The general graph_edit handler also accepts project, inspector and director edits.
// Keep this surface to explicit graph operations, without implicit selection fallbacks.
function validOp(value: unknown): boolean {
  if (!record(value) || !nonempty(value.op) || !Object.hasOwn(editFields, value.op)) return false
  const op = value.op
  if (Object.keys(value).some((k) => k !== 'op' && !editFields[op].includes(k))) return false
  if (op.startsWith('edge_')) return nonempty(value.fromNodeId) && nonempty(value.toNodeId)
  if (op.startsWith('group_')) return op === 'group_add' || nonempty(value.groupId)
  if (op === 'auto_layout') return true
  if (!nonempty(value.nodeId) || (value.params !== undefined && !record(value.params))) return false
  return op !== 'node_add' || nonempty(value.typeId)
}

function safeParams(value: unknown, depth = 0): boolean {
  if (depth > 32) return false
  if (!value || typeof value !== 'object') return true
  return Object.entries(value).every(
    ([key, item]) =>
      !/(?:^|[.[])(?:__proto__|prototype|constructor)(?:$|[.\]])/.test(key) &&
      safeParams(item, depth + 1)
  )
}

/** Small, purpose-specific argument descriptions. Never expose the full MCP catalog. */
const tools = [
  {
    name: 'graph_read',
    description: 'Read the live canvas, current selection and edges.',
    inputSchema: { nodeId: 'string?', nodeIds: 'string[]?', includeParams: 'boolean?' }
  },
  {
    name: 'graph_node_types',
    description: 'List types. Specify typeId for ports, defaults and options.',
    inputSchema: { typeId: 'string?', includeParams: 'boolean?' }
  },
  {
    name: 'graph_edit',
    description:
      'Edit the current graph. Give explicit node IDs. Use node_upsert with typeId to create, node_update to change. Example: {"ops":[{"op":"node_upsert","nodeId":"img1","typeId":"asset.image","params":{"prompt":"..."}}],"autoLayout":true}. The user reviews the batch.',
    inputSchema: {
      ops: [{ op: 'one of the following keys', fieldsByOp: editFields }],
      autoLayout: 'boolean?'
    }
  },
  {
    name: 'task_run',
    description: 'Run specific nodes and dependencies after confirmation. Waits for completion.',
    inputSchema: { nodeIds: 'nonempty string[]' }
  },
  {
    name: 'task_status',
    description: 'Check a run from this turn.',
    inputSchema: { mcpTaskId: 'string' }
  }
]

export function canvasAgentTools(
  turn: Turn,
  ctx: McpRequestContext & { sessionId: string; signal: AbortSignal },
  broker: Pick<PiAskUserBroker, 'ask'>,
  invoke: (name: string, args: Args, ctx: McpRequestContext) => Promise<McpToolCallOutcome>,
  sessionApprovals: Set<string>
) {
  const { assetId, projectRoot, id } = turn
  const { sessionId, signal } = ctx
  // The session runner owns this set. A grant covers edits and runs on just this canvas.
  const approvalKey = JSON.stringify([projectRoot, assetId, id])
  const runs = new Set<string>()
  let canvas = assetId
  async function call(name: string, args: Args): Promise<string> {
    signal.throwIfAborted()
    if (
      !safeParams(args) ||
      (args.assetId !== undefined &&
        (!nonempty(args.assetId) || ![assetId, 'current', 'active'].includes(args.assetId)))
    )
      throw fail(invalidTool)
    let scoped: Args
    switch (name) {
      case 'graph_read':
        scoped = {
          assetId,
          includeParams: args.includeParams === true,
          ...(nonempty(args.nodeId) ? { nodeId: args.nodeId } : {}),
          ...(ids(args.nodeIds) ? { nodeIds: args.nodeIds } : {})
        }
        break
      case 'graph_node_types':
        scoped = nonempty(args.typeId)
          ? { typeId: args.typeId, includeParams: args.includeParams === true }
          : {}
        break
      case 'graph_edit':
        if (
          !Array.isArray(args.ops) ||
          !args.ops.length ||
          !args.ops.every(validOp) ||
          Object.keys(args).some((key) => !['assetId', 'ops', 'autoLayout'].includes(key))
        )
          throw fail(invalidTool)
        scoped = {
          assetId,
          ops: args.ops,
          ...(typeof args.autoLayout === 'boolean' ? { autoLayout: args.autoLayout } : {})
        }
        break
      case 'task_run': {
        const nodeIds = args.nodeIds ?? (nonempty(args.nodeId) ? [args.nodeId] : [])
        if (!ids(nodeIds)) throw fail(invalidTool)
        scoped = { assetId, nodeIds: [...new Set(nodeIds.map((v) => v.trim()))], wait: true }
        break
      }
      case 'task_status':
        if (!nonempty(args.mcpTaskId) || !runs.has(args.mcpTaskId)) throw fail(invalidTool)
        scoped = { mcpTaskId: args.mcpTaskId, waitMs: 12000 }
        break
      default:
        throw fail(invalidTool)
    }
    let remember = false
    if ((name === 'graph_edit' || name === 'task_run') && !sessionApprovals.has(approvalKey)) {
      const yes = formatBi(allow)
      const always = formatBi(allowForChat)
      const answer = await broker.ask({
        sessionId,
        signal,
        canvasApproval: true,
        question: formatBi(
          name === 'graph_edit' ? editQuestion : runQuestion,
          canvasAgentLabel(id)
        ),
        hint: JSON.stringify({ canvas, tool: name, ...scoped }, null, 2),
        options: [formatBi(reject), yes, always]
      })
      signal.throwIfAborted()
      if (answer.fromCustom || (answer.answer !== yes && answer.answer !== always))
        throw fail(declined)
      remember = answer.answer === always
    }
    const { result, error } = await invoke(name, scoped, {
      ...ctx,
      mode: 'craft',
      canvasAgentRoot: projectRoot
    })
    signal.throwIfAborted()
    if (error) throw new Error(error)
    if (!record(result) || (result.assetId !== undefined && result.assetId !== assetId))
      throw fail(invalidTool)
    // A stale tab, failed dispatch or cancelled request must not leave a grant behind.
    if (remember) sessionApprovals.add(approvalKey)
    if (name === 'graph_read' && nonempty(result.assetName)) canvas = result.assetName
    if (name === 'task_run' && nonempty(result.mcpTaskId)) runs.add(result.mcpTaskId)
    // A catalog with full port lists can crowd later node types out of the model context.
    if (name === 'graph_node_types' && !scoped.typeId && Array.isArray(result.types)) {
      return JSON.stringify(
        result.types.filter(record).map(({ typeId, label }) => ({ typeId, label }))
      )
    }
    return JSON.stringify(result, (key, value) =>
      key === 'mcpImages' || (typeof value === 'string' && value.startsWith('data:'))
        ? undefined
        : sanitizeToolCardValue(key, value)
    )
  }
  return { tools, call }
}
