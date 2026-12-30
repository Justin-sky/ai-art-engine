import { describe, expect, it, vi } from 'vitest'
import { parseCanvasAgentMention } from '@shared/canvasAgentMention'
import { agentMentionTarget } from '../src/renderer/src/features/chat/agentMentionTarget'

describe('manual agent target for the composer and send queue', () => {
  const studio = 'F:/studio'
  const project = 'F:/clientdev_2021'
  const canvas = { assetId: 'graph-1', name: 'Graph' }
  const mention = (text: string) => parseCanvasAgentMention('@Codex\u00a0' + text)!

  it.each([
    '使用工作流「游戏数值与关卡分析」（game-analysis）：可以在画布上创建节点\u00a0使用对本项目进行分析',
    '/game-analysis 使用对本项目进行分析',
    '分析当前项目'
  ])('selects the chat project without consulting Studio for %s', (text) => {
    const active = vi.fn(() => canvas)
    expect(agentMentionTarget(mention(text), project, studio, active)).toEqual({
      kind: 'project',
      workspace: project
    })
    expect(agentMentionTarget(mention(text), '', studio, active)).toBe('local')
    expect(active).not.toHaveBeenCalled()
  })

  it('checks the active canvas only for canvas work and snapshots its identity', () => {
    const task = mention('读取当前画布')
    const active = vi.fn(() => canvas)
    expect(agentMentionTarget(task, project, studio, active)).toBe('canvasRequired')
    expect(agentMentionTarget(task, studio, studio, () => undefined)).toBe('canvasRequired')
    const target = agentMentionTarget(task, 'f:\\Studio\\', studio, active)
    expect(target).toEqual({
      kind: 'canvas',
      name: 'Graph',
      canvasAgent: { assetId: 'graph-1', projectRoot: studio }
    })
    expect(active).toHaveBeenCalledOnce()
  })

  it.each(['', '@Claude task', '/canvas', '/canvas @Claude task'])('rejects %s', (text) => {
    expect(agentMentionTarget(mention(text), studio, studio, () => canvas)).toBe('agentRequest')
  })
})
