import { describe, expect, it } from 'vitest'
import { externalIds } from '@shared/agents'
import { canvasAgentLabel, parseCanvasAgentMention } from '@shared/canvasAgentMention'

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
