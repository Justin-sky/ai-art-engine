import { reactive } from 'vue'
import { describe, expect, it } from 'vitest'
import { isDirectImageRequest, type AgentCatalog, type AgentPlan } from '@shared/agents'
import { defaultRsiConfig } from '@shared/rsi'
import {
  agentDashboard,
  agentRunOptions,
  needsPi,
  swarmCommand
} from '../src/renderer/src/features/chat/agents'
import { isRsiApproval } from '../src/renderer/src/features/chat/rsi'
import { describeToolAction } from '../src/renderer/src/features/chat/toolAction'

const single: AgentPlan = { mode: 'single', members: [{ id: 'codex', model: 'gpt-5.4' }] }
const team: AgentPlan = { mode: 'multi', members: [{ id: 'claude' }, ...single.members] }
const remote: AgentPlan = {
  ...team,
  mode: 'multi-rsi',
  remote: { serverId: 'local1', project: 'game' }
}

describe('swarm command', () => {
  it.each(['/swarm', ' /SWARM ', '/swarm on', '/swam', '/swam ON'])('activates on %s', (text) => {
    expect(swarmCommand(text)).toEqual({ enable: true, task: '' })
  })
  it.each(['/swarm off', '/swam OFF'])('deactivates on %s', (text) => {
    expect(swarmCommand(text)).toEqual({ enable: false, task: '' })
  })
  it.each(['/swarm', '/swam'])('keeps the full inline task for %s', (command) => {
    expect(swarmCommand(`${command} check paths\nreview changes`)).toEqual({
      enable: true,
      task: 'check paths\nreview changes'
    })
  })
  it.each(['ask /swam', '/swarm-tool', '/swam/dir', '/model'])('does not intercept %s', (text) => {
    expect(swarmCommand(text)).toBeUndefined()
  })
})

describe('chat agents', () => {
  it('recognizes direct image commands without intercepting requests for text or code', () => {
    for (const text of [
      '生成一张图',
      '请帮我生成一张图片，雪山日落',
      '生成一张雪山日落的图片',
      '帮我画一只猫',
      '画张赛博朋克风的海报',
      '用 Claude Code 帮我生成一个猫咪图标',
      '画一幅插画。',
      '生图',
      'Generate an image of a cat',
      'Please create a picture.',
      'Draw me a sleeping kitten',
      'Create a retro travel poster for Paris',
      'Paint a watercolor sunset'
    ])
      expect(isDirectImageRequest(text), text).toBe(true)
    for (const text of [
      '生成一张图的提示词',
      '如何生成一张图？',
      '生成一张图表',
      '帮我画一张登录流程图',
      '帮我画一只猫的 SVG 代码',
      '画一张折线图',
      '写个脚本生成一张图',
      '生成一张图，分析失败原因',
      '生成一张图\n检查项目',
      'Generate an image prompt',
      'Draw a flowchart of the checkout process',
      'Draw a conclusion from the logs',
      'Create a script to generate an image',
      'Generate an analysis of the image',
      'Create a Docker image',
      'Generate a caption for this picture',
      'Create an image of the API diagram',
      '/image'
    ])
      expect(isDirectImageRequest(text), text).toBe(false)
  })

  it('uses the Pi model only by default and for a local team that explicitly includes Pi', () => {
    expect(needsPi()).toBe(true)
    expect(needsPi(single)).toBe(false)
    expect(needsPi(team)).toBe(false)
    expect(needsPi(remote)).toBe(false)
    expect(needsPi({ ...team, members: [...team.members, { id: 'pi' }] })).toBe(true)
  })

  it('keeps the lead, edits and model selection without inheriting Pi execution settings', () => {
    for (const plan of [single, team]) {
      const options = agentRunOptions(
        reactive({ ...plan, allowEdits: true }),
        defaultRsiConfig(),
        'craft'
      )
      expect(structuredClone(options)).toEqual({ agents: { ...plan, allowEdits: true } })
    }
  })

  it('isolates the RSI configuration and clones the team and server details for IPC', () => {
    const config = reactive({
      ...defaultRsiConfig(),
      checks: [{ kind: 'json' as const, path: 'settings.json' }]
    })
    const options = agentRunOptions(reactive(remote), config, 'craft')
    expect(structuredClone(options)).toEqual({ agents: remote, persistentMode: true, rsi: config })
    config.checks[0].path = 'changed'
    expect(options?.rsi?.checks?.[0].path).toBe('settings.json')
    expect(agentRunOptions(remote, undefined, 'craft')).toBeNull()
    expect(agentRunOptions(remote, { ...config, maxRounds: 0 }, 'craft')).toBeNull()
  })

  it('does not start automated, non-Craft, malformed, or mixed-host tasks', () => {
    const config = defaultRsiConfig()
    expect(agentRunOptions(team, undefined, 'craft', true)).toBeNull()
    expect(agentRunOptions(single, undefined, 'ask')).toBeNull()
    expect(agentRunOptions(remote, config, 'plan')).toBeNull()
    for (const plan of [
      { ...team, members: single.members },
      { ...remote, members: [...team.members, { id: 'pi' as const }] },
      { ...team, members: [...team.members, ...team.members] },
      { ...remote, allowEdits: true },
      { ...remote, remote: { ...remote.remote!, token: 'not-a-session-field' } }
    ])
      expect(agentRunOptions(plan, config, 'craft')).toBeNull()
  })

  it('links only a matching server and never includes the access token', () => {
    const server: AgentCatalog['remote'] = {
      serverId: 'local1',
      url: 'https://example.invalid',
      projects: ['game'],
      agents: []
    }
    expect(agentDashboard(server, 'local1')).toBe('https://example.invalid/')
    expect(agentDashboard(server, 'other')).toBe('')
    for (const url of [
      'https://abc:xyz@example.invalid',
      'https://example.invalid/?token=123',
      'javascript:alert(0)',
      'file:///a',
      'bad'
    ]) {
      expect(agentDashboard({ ...server, url }, 'local1')).toBe('')
    }
  })

  it('uses localized member roles instead of a shell command label', () => {
    const tool = { name: 'Claude Code · evaluate' }
    expect(describeToolAction(tool, false).label).toBe('Claude Code 正在独立评审')
    expect(describeToolAction({ ...tool, state: 'done' }, true).label).toBe(
      'Claude Code finished the review'
    )
    expect(describeToolAction({ name: 'Codex · propose' }, false).label).toBe('Codex 正在生成方案')
    const draw = { name: 'Claude Code · draw' }
    expect(describeToolAction(draw, false).label).toBe('Claude Code 正在绘制矢量图')
    expect(describeToolAction({ ...draw, state: 'done' }, false).label).toBe(
      'Claude Code 已生成 PNG 图片'
    )
    const turn = { name: 'Claude Code · propose' }
    expect(describeToolAction({ ...turn, state: 'done' }, false).label).toBe(
      'Claude Code 已返回本轮结果'
    )
    expect(describeToolAction({ ...turn, state: 'error' }, false).label).toBe(
      'Claude Code 操作失败'
    )
    expect(describeToolAction({ name: 'Pi · verify' }, true).label).toBe(
      'Pi is verifying the result'
    )
    expect(describeToolAction({ name: 'Antigravity · trial' }, false).label).toBe(
      'Antigravity 正在试验策略'
    )
    expect(describeToolAction({ name: 'OpenCode · compare' }, true).label).toBe(
      'OpenCode is comparing proposals'
    )
  })

  it('keeps file approvals literal and restricted to explicit options', () => {
    for (const question of [
      'Agent 已生成候选改动。是否将下列改动写入工程？',
      'Apply these proposed agent changes to the project?'
    ]) {
      expect(isRsiApproval({ question, hint: '--- src/file.ts\n+++ src/file.ts\n+change' })).toBe(
        true
      )
      expect(isRsiApproval({ question })).toBe(false)
    }
  })
})
