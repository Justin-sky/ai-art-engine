export const externalIds = ['codex', 'claude', 'antigravity', 'opencode'] as const
export type ExternalAgentId = (typeof externalIds)[number]
export interface AgentInfo {
  id: ExternalAgentId
  available: boolean
  transport?: 'acp' | 'cli'
  version?: string
  detail?: string
}

export interface AgentMember {
  id: ExternalAgentId | 'pi'
  model?: string
}

// These match the user's language regardless of the UI locale.
const imageCommandZh =
  /^请?(?:帮我|给我|为我)?(?:生图|(?:生成|画|绘制|创建)[一1]?(?:[张幅个][^，,:：]*)?(?:图(?:片|像|标)?|照片|插画|海报|壁纸|头像|封面|画))(?:吧|一下)?(?:[，,:： ]\s*.+)?$/u // cjk-ok
// Drawing verbs can name the subject directly, without an image noun.
const drawSubjectZh = /^请?(?:帮我|给我|为我)?(?:画|绘制)[一1]?[张幅只个位座条匹棵朵辆头]\s*\S/u // cjk-ok
const imageCommandEn =
  /^(?:please\s+)?(?:generate|create|draw|make|paint|sketch)\s+(?:[\w-]+\s+){0,6}(?:image|picture|photo|illustration|poster|wallpaper|avatar|portrait|painting|icon)(?:\s+(?:of|for|with|in|depicting|showing)\s+.+|[:,]\s*.+)?$/i
const drawSubjectEn = /^(?:please\s+)?(?:draw|paint|sketch)\s+(?:me\s+)?(?:a|an|one|the|my)\s+\S/i
const textTaskZh =
  /提示词|代码|脚本|接口|函数|图表|(?:流程|架构|示意|时序|关系|依赖|折线|柱状|饼|散点|思维导|类)图|教程|报错|失败|如何|怎么|能否|是否|分析|修复|实现|写入|修改|解释|检查|描述一下/u // cjk-ok
const textTaskEn =
  /\b(?:prompts?|code|scripts?|api|functions?|charts?|flowcharts?|diagrams?|graphs?|tables?|conclusions?|captions?|descriptions?|tutorial|explain|analyse|analyze|analysis|debug|fix|mermaid|docker|container image|disk image)\b/i

/** Only direct image requests. Code, prompts and questions still belong to the selected agent. */
export function isDirectImageRequest(text: string): boolean {
  const task = text
    .trim()
    .replace(/^(?:请)?(?:使用|用|让)\s*claude\s*code[，,:： ]*/iu, '') // cjk-ok
    .replace(/[。.!！]+$/u, '')
    .trim()
  if (!task || task.length > 1024 || /[\r\n?？]/.test(task)) return false
  if (textTaskZh.test(task) || textTaskEn.test(task)) return false
  return (
    imageCommandZh.test(task) ||
    drawSubjectZh.test(task) ||
    imageCommandEn.test(task) ||
    drawSubjectEn.test(task)
  )
}

export interface AgentPlan {
  mode: 'single' | 'multi' | 'multi-rsi'
  /** Ordered, the first member owns the candidate. Pi alone uses the original harness. */
  members: AgentMember[]
  remote?: { project: string; serverId: string }
  allowEdits?: boolean
}

export function isLocalClaude(plan: AgentPlan | undefined): boolean {
  return (
    plan?.mode === 'single' &&
    !plan.remote &&
    plan.members.length === 1 &&
    plan.members[0]?.id === 'claude'
  )
}

export function isClaudeDrawing(plan: AgentPlan | undefined, text: string): boolean {
  return isLocalClaude(plan) && isDirectImageRequest(text)
}

export interface AgentConnection {
  url: string
  token: string
}
export interface AgentCatalog {
  agents: AgentInfo[]
  remote?: {
    url: string
    serverId: string
    projects: string[]
    agents: AgentInfo[]
    error?: string
    allowEdits?: boolean
  }
  error?: string
}

const only = (x: unknown, keys: string[]): boolean =>
  !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).every((k) => keys.includes(k))

/** No paths, arbitrary argv, tokens or additional privileges in session data. */
export function validAgentPlan(value: unknown): value is AgentPlan {
  const plan = value as AgentPlan
  if (
    !only(value, ['mode', 'members', 'remote', 'allowEdits']) ||
    !['single', 'multi', 'multi-rsi'].includes(plan.mode) ||
    !Array.isArray(plan.members) ||
    plan.members.length > 5 ||
    (plan.mode === 'single' ? plan.members.length !== 1 : plan.members.length < 2) ||
    (plan.allowEdits !== undefined && typeof plan.allowEdits !== 'boolean') ||
    (plan.mode === 'multi-rsi' && plan.allowEdits === true)
  )
    return false
  if (
    plan.remote !== undefined &&
    (!only(plan.remote, ['project', 'serverId']) ||
      typeof plan.remote.project !== 'string' ||
      !/^[\w.-]{1,128}$/.test(plan.remote.project) ||
      /^\.+$/.test(plan.remote.project) ||
      typeof plan.remote.serverId !== 'string' ||
      !/^[\w-]{1,128}$/.test(plan.remote.serverId))
  )
    return false
  const seen = new Set<string>()
  for (const m of plan.members) {
    if (!only(m, ['id', 'model']) || seen.has(m.id)) return false
    if (m.id === 'pi') {
      if (plan.mode === 'single' || plan.remote || m.model !== undefined) return false
    } else if (
      !externalIds.includes(m.id) ||
      (m.model !== undefined &&
        (typeof m.model !== 'string' ||
          !/^\w[\w./:@+-]{0,159}$/.test(m.model) ||
          m.model.split('/').includes('..')))
    )
      return false
    seen.add(m.id)
  }
  return true
}
