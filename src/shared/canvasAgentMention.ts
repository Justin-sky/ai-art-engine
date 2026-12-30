import { externalIds, type ExternalAgentId } from './agents'

const labels: Record<ExternalAgentId, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
  opencode: 'OpenCode'
}

export function canvasAgentLabel(id: ExternalAgentId): string {
  return labels[id]
}

/** Only a standalone leading mention delegates a turn. Keep asset references in the task intact. */
export function parseCanvasAgentMention(
  text: string
): { id: ExternalAgentId; task: string } | undefined {
  const input = text.trim()
  const token = /^@([a-z]+)/i.exec(input)
  if (!token) return
  const id = externalIds.find((name) => name === token[1].toLowerCase())
  if (!id) return
  let rest = input.slice(token[0].length)
  if (id === 'claude') rest = rest.replace(/^[^\S\r\n]+code\b/i, '')
  // Check the boundary after the full name, including e.g. "@Claude Code/image.png".
  if (rest && !/^[\s:：,，]/.test(rest)) return
  return { id, task: rest.trimStart().replace(/^[:：,，]\s*/, '') }
}
