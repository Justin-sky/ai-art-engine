import { describe, expect, it } from 'vitest'
import { createAgentWorkflow } from '@shared/agentWorkflow'
import type { GraphDocument, GraphNodeParams } from '@shared/graph/types'
import { selectWorkflowCanvas, workflowCanvasKey } from '@shared/workflowCanvas'

const assetId = '11111111-2222-3333-4444-555555555555'
function source() {
  const node = (id: string, typeId: string, params: GraphNodeParams) => ({
    id,
    typeId,
    params,
    position: { x: 0, y: 0 },
    category: 'asset'
  })
  const doc = {
    nodes: [
      node('node-num', 'game.numerical', {
        gameNumericalJson: JSON.stringify({
          schema: 'numerical@1',
          padding: '星'.repeat(1800),
          price: 19890,
          nested: { password: 'no-secret' }
        }),
        gameLevelsJson: '{"stages":15}',
        text: 'private note'
      }),
      node('node-build', 'game.build', { gameBuildJson: '{"active":"late"}' }),
      node('node-eco', 'game.economyModel', {
        gameEconomyModelJson:
          '{"schema":"economy@1","rules":[{"condition":"wallet >= priceKit"}],"media":"data:image/png;base64,SECRETDATA"}'
      }),
      node('node-empty', 'game.numerical', { gameNumericalJson: '' }),
      node('node-extra', 'game.build', { gameBuildJson: '{"active":"unrelated"}' }),
      node('node-note', 'note.text', { text: 'private note' })
    ],
    edges: [
      { id: '1', source: 'node-num', target: 'node-build', targetPort: 'in-numerical' },
      { id: '2', source: 'node-build', target: 'node-eco', targetPort: 'in-build' },
      { id: '3', source: 'node-extra', target: 'node-eco', targetPort: 'other' }
    ],
    viewport: { x: 0, y: 0, zoom: 1 }
  } as GraphDocument
  return { assetId, name: 'Test', sameWorkspace: true, doc }
}
function plan(task: string) {
  return createAgentWorkflow({
    title: 'Inspect',
    nodes: [
      { title: 'First', task, agent: 'codex', permission: 'read-only' },
      { title: 'Verify', task: 'Check project files' }
    ]
  })!
}
describe('workflow canvas references', () => {
  it('ignores a Codex skill description but still checks an explicit canvas operation', () => {
    const flow = createAgentWorkflow({
      title: 'Analyze sources',
      nodes: [
        {
          title: 'Mechanics',
          agent: 'codex',
          task: '使用工作流「游戏数值与关卡分析」（game-analysis）：可在画布上创建节点\u00a0分析本项目源码'
        }
      ]
    })!
    expect(selectWorkflowCanvas(flow)).toBeUndefined()
    flow.nodes[0].task += '，读取当前画布中的数值节点'
    expect(selectWorkflowCanvas(flow)).toBe('canvasUnavailable')
  })
  it('includes complete structured evidence and upstream inputs only, scoped to the approved step', () => {
    const w = plan('核验画布 ' + assetId + ' 的 node-eco')
    const selected = selectWorkflowCanvas(w, { ...source(), sameWorkspace: false })
    if (!selected || typeof selected === 'string') throw Error(String(selected))
    const text = selected.data[workflowCanvasKey(w.nodes[0])]
    expect(Object.keys(selected.data)).toHaveLength(1)
    expect(JSON.parse(text)).toMatchObject({
      assetId,
      nodes: [
        {
          id: 'node-eco',
          params: {
            gameEconomyModelJson: {
              schema: 'economy@1',
              rules: [{ condition: 'wallet >= priceKit' }]
            }
          }
        },
        { id: 'node-build', params: { gameBuildJson: { active: 'late' } } },
        {
          id: 'node-num',
          params: { gameNumericalJson: { price: 19890 }, gameLevelsJson: { stages: 15 } }
        }
      ],
      edges: [{ source: 'node-num' }, { source: 'node-build' }]
    })
    expect(text).not.toMatch(/private note|no-secret|SECRETDATA|node-empty|unrelated/)
    expect(selected.data[workflowCanvasKey({ ...w.nodes[0], agent: 'claude' })]).toBeUndefined()
    expect(selected.data[workflowCanvasKey({ ...w.nodes[0], task: 'Replace' })]).toBeUndefined()
    expect(selected.data[workflowCanvasKey(w.nodes[1])]).toBeUndefined()
  })
  it('captures a fresh snapshot on retry, omitting completed steps and downstream nodes', () => {
    const w = plan('Inspect node-num')
    const live = source()
    const first = selectWorkflowCanvas(w, live)
    live.doc.nodes[0].params.gameNumericalJson = '{"price":4980}'
    w.nodes[0].status = 'failed'
    const retry = selectWorkflowCanvas(w, live)
    expect(JSON.stringify(first)).toContain('19890')
    expect(JSON.stringify(retry)).toContain('4980')
    expect(JSON.stringify(retry)).not.toMatch(/node-eco|node-build/)
    w.nodes[0].status = 'completed'
    expect(selectWorkflowCanvas(w, live)).toBeUndefined()
  })
  it('does not fall back to another canvas, a hidden document or an implicit cross-project match', () => {
    const w = plan('核验当前画布的经济模型')
    expect(selectWorkflowCanvas(w)).toBe('canvasUnavailable')
    expect(selectWorkflowCanvas(w, { ...source(), sameWorkspace: false })).toBe('canvasUnavailable')
    expect(
      selectWorkflowCanvas(plan('canvas ' + crypto.randomUUID() + ' node-num'), source())
    ).toBe('canvasUnavailable')
    expect(selectWorkflowCanvas(plan('node-num node-missing'), source())).toBe('canvasUnavailable')
    expect(selectWorkflowCanvas(plan('Inspect project files'), source())).toBeUndefined()
    expect(selectWorkflowCanvas(plan('Draw a canvas in HTML'), source())).toBeUndefined()
    expect(
      selectWorkflowCanvas(plan('Edit the current canvas node-note'), source())
    ).toBeUndefined()
    expect(selectWorkflowCanvas(plan('Edit poster canvas node-picture'))).toBeUndefined()
    expect(selectWorkflowCanvas(plan('Read current canvas'), source())).toMatchObject({
      recipients: ['First (codex)']
    })
    expect(
      selectWorkflowCanvas(plan('经济模型画布 ' + assetId + ' node-eco'), {
        ...source(),
        doc: { ...source().doc, nodes: [] }
      })
    ).toBe('canvasUnavailable')
    expect(selectWorkflowCanvas(w, source())).toMatchObject({ recipients: ['First (codex)'] })
  })
  it('rejects missing, malformed or oversized documents instead of silently truncating JSON', () => {
    const live = source()
    const w = plan('Check node-eco')
    expect(selectWorkflowCanvas(plan('Read node-empty'), live)).toBe('canvasInvalid')
    live.doc.nodes[2].params.gameEconomyModelJson = '{'
    expect(selectWorkflowCanvas(w, live)).toBe('canvasInvalid')
    live.doc.nodes[2].params.gameEconomyModelJson = JSON.stringify({ title: '星'.repeat(35000) })
    expect(selectWorkflowCanvas(w, live)).toBe('canvasTooLarge')
  })
})
