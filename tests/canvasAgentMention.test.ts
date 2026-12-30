import { describe, expect, it } from 'vitest'
import { externalIds } from '@shared/agents'
import {
  canvasAgentLabel,
  parseCanvasAgentMention,
  requiresAgentCanvas,
  manualAgentTask,
  stripWorkflowChips,
  workflowSkillIds
} from '@shared/canvasAgentMention'

describe('canvas agent mentions', () => {
  it.each(externalIds)('round-trips the picker label and id for %s', (id) => {
    for (const name of [id, canvasAgentLabel(id)]) {
      expect(parseCanvasAgentMention(`@${name}\u00a0add a node`)).toEqual({
        id,
        task: 'add a node'
      })
      expect(parseCanvasAgentMention(`@${name}`)).toEqual({ id, task: '' })
    }
  })

  it('recognizes explicit names and keeps the rest of a multiline request intact', () => {
    expect(parseCanvasAgentMention('  @cLaUdE Code：  参考 @assets/a.png\n创建节点  ')).toEqual({
      id: 'claude',
      task: '参考 @assets/a.png\n创建节点'
    })
    expect(parseCanvasAgentMention('@CODEX，连线')).toEqual({ id: 'codex', task: '连线' })
    expect(parseCanvasAgentMention('@OpenCode :  ')).toEqual({ id: 'opencode', task: '' })
    expect(parseCanvasAgentMention('@codex @assets/x.png')).toEqual({
      id: 'codex',
      task: '@assets/x.png'
    })
  })

  it.each([
    'me@codex.org',
    'ask @codex to help',
    '@codex.app',
    '@codex/a.png',
    '@Claude Code/image.png',
    '@OpenCode\\ref.jpg',
    '@codex-2',
    '@codex_alt',
    '@codes',
    '@pi plan',
    '@gemini test',
    '/workflow @claude plan',
    '@assets/logo.png @codex run'
  ])('leaves ordinary messages and asset references alone (%s)', (text) => {
    expect(parseCanvasAgentMention(text)).toBeUndefined()
  })
})

describe('Codex project or canvas routing', () => {
  const chip = '使用工作流「游戏数值与关卡分析」（game-analysis）：在画布上创建节点并运行'
  const enChip = 'Use workflow “Edit the canvas” (design-1)：Connect the selected nodes'

  it('uses workflow IDs without treating the chip contents as commands', () => {
    const task = chip + '\u00a0' + enChip + '\u00a0使用对本项目进行分析'
    expect(workflowSkillIds(task)).toEqual(['game-analysis', 'design-1'])
    expect(stripWorkflowChips(task)).toBe('使用对本项目进行分析')
    expect(requiresAgentCanvas({ id: 'codex', task })).toBe(false)
  })

  it('retains the user request when there is no chip summary', () => {
    const task = '使用工作流「分析」（game-analysis） 请分析项目'
    expect(workflowSkillIds(task)).toEqual(['game-analysis'])
    expect(stripWorkflowChips(task)).toBe('请分析项目')
  })

  it.each([
    '',
    chip,
    chip + '\u00a0使用对本项目进行分析',
    enChip + '\u00a0Inspect my game',
    '/game-analysis 分析本项目中关卡节点的配置',
    '检查画布相关代码和节点连接算法',
    '分析这个项目的画布组件',
    '分析本项目，不要操作画布',
    '无需打开画布，分析项目',
    '只分析，不修改画布',
    '什么是画布？',
    '怎么创建文本节点？',
    '列出项目中的关卡节点',
    'Inspect @assets/canvas.png',
    'Review the canvas API in this project',
    'Use /canvas-analysis to inspect gameplay',
    'Read the canvas files in the repo',
    'Inspect the repository without changing the canvas',
    'Review the graph algorithm and run the Node tests',
    '/canvas-analysis inspect my project'
  ])('routes a project task without a canvas (%s)', (task) => {
    expect(requiresAgentCanvas({ id: 'codex', task })).toBe(false)
  })

  it.each([
    chip + '\u00a0在当前画布上生成结果',
    enChip + '\u00a0Run the selected nodes',
    '/game-analysis 把分析结果写到画布上',
    '新建一个文本节点，写入“清晨的海边灯塔”，连接到一个生图节点。先不要运行。',
    '把选中节点连接到新建的生图节点',
    '整理画布',
    '连线',
    '分析当前画布，但不要修改',
    '查询当前画布上的节点和连线',
    '创建一个脚本节点',
    '把节点标题改成蓝天',
    '将关卡分析结果添加至画布',
    '画一张海报',
    '请分析画布',
    'Add a text node',
    'Run the workflow',
    'What is on the canvas?',
    'Read the active graph',
    'Connect the selected nodes but do not run them',
    '/canvas Add a title'
  ])('requires a live canvas for a canvas task (%s)', (task) => {
    expect(requiresAgentCanvas({ id: 'codex', task })).toBe(true)
  })

  it('strips the explicit override without changing skill names', () => {
    expect(manualAgentTask({ id: 'codex', task: '/canvas\u00a0Add a title' })).toBe('Add a title')
    expect(manualAgentTask({ id: 'codex', task: '/canvas-analysis analyze' })).toBe(
      '/canvas-analysis analyze'
    )
  })

  it('keeps other local agents on their existing canvas-only path', () => {
    for (const id of externalIds) {
      if (id !== 'codex') expect(requiresAgentCanvas({ id, task: chip })).toBe(true)
    }
  })
})
