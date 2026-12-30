import { describe, expect, it } from 'vitest'
import {
  createNodeFromType,
  getNodePorts,
  isNodeDeletable,
  listAddableNodeTypes
} from '../src/shared/graph'
import { GAME_PRODUCTION_NODE_TYPE_IDS } from '../src/shared/graph/nodeRole'
import { graphOutputNodeId } from '../src/shared/graph/types'

const CANVAS_ADDABLE_NODE_TYPES = [
  'asset.image',
  'asset.model3d',
  'asset.spatialWorld',
  'asset.motion',
  'novel.outline',
  'asset.novel',
  'asset.screenplay',
  'anim.2d',
  'svg.anim',
  'svg.gen',
  'frame.animGen',
  'asset.video',
  'asset.voice',
  // 声音资产的变体节点（ElevenLabs 对话 / 音效端点、音乐生成）
  'asset.dialogue',
  'asset.sfx',
  'asset.music',
  'note.text',
  'text.plain',
  'image.adVariants',
  'image.align',
  'image.emotion',
  'image.iconPack',
  'image.lighting',
  'image.multiAngle',
  'image.portraitTexture',
  'image.portrait',
  'image.process',
  'image.select',
  'media.bundle',
  'video.select',
  'voice.select',
  'video.lipSync',
  'video.framePull',
  // 视频语义分组（两节点直连：视频拆解 -> 视频重制）
  'semantic.analyze',
  'semantic.rebuild',
  'image.toPrompt',
  'decisions.judge',
  'prompt.optimize',
  // 影视流水线（film.workbench 合一工作台 + film.shot 单镜精修；旧四阶段节点 addable=false 仅存档兼容）
  'film.workbench',
  'film.shot',
  'comic.page',
  'model.pose',
  'model.rigSkin',
  'model.segment',
  'model.meshComplete',
  'model.retopology',
  'model.rigCheck',
  'model.retarget',
  'model.convert',
  'model.texture',
  'model.animation',
  'stage.2d',
  'text.select',
  'spatialWorld.export',
  'script.run',
  'game.audioDsp',
  'game.build',
  'game.economy',
  'game.economyModel',
  'game.numerical'
] as const

describe('graph canvas menu nodes', () => {
  it('keeps precisely the five tools shown by the game menu', () => {
    const ids = [
      'game.audioDsp',
      'game.build',
      'game.economy',
      'game.economyModel',
      'game.numerical'
    ]
    expect([...GAME_PRODUCTION_NODE_TYPE_IDS].sort()).toEqual(ids)
    expect(
      listAddableNodeTypes('canvasAsset')
        .map((x) => x.typeId)
        .filter((x) => x.startsWith('game.'))
        .sort()
    ).toEqual(ids)
  })
  for (const scope of ['workflow', 'screenplayAsset', 'directorAsset'] as const) {
    it(`${scope} exposes every addable node type except outputs`, () => {
      const typeIds = listAddableNodeTypes(scope)
        .map((def) => def.typeId)
        .sort()
      expect(typeIds).toEqual([...CANVAS_ADDABLE_NODE_TYPES].sort())
    })
  }

  it('canvasAsset exposes generate nodes plus the timeline output', () => {
    const typeIds = listAddableNodeTypes('canvasAsset')
      .map((def) => def.typeId)
      .sort()
    expect(typeIds).toEqual([...CANVAS_ADDABLE_NODE_TYPES, 'output.timeline'].sort())
  })

  it('classic output nodes are deletable', () => {
    const fixed = createNodeFromType(
      'output.image',
      { x: 0, y: 0 },
      { id: graphOutputNodeId('image') }
    )
    const extraA = createNodeFromType('output.video', { x: 40, y: 0 }, { id: 'node-out-a' })
    const extraB = createNodeFromType('output.director', { x: 80, y: 0 }, { id: 'node-out-b' })
    expect(isNodeDeletable(fixed)).toBe(true)
    expect(isNodeDeletable(extraA)).toBe(true)
    expect(isNodeDeletable(extraB)).toBe(true)
    expect(extraA.id).not.toBe(extraB.id)
  })

  it('generate asset nodes have input and output ports', () => {
    for (const typeId of [
      'asset.image',
      'asset.video',
      'asset.voice',
      // 声音资产的变体节点：端口与声音节点一致（音频入 / 音频出）
      'asset.dialogue',
      'asset.sfx',
      'asset.music',
      'asset.screenplay'
    ] as const) {
      const node = createNodeFromType(typeId, { x: 0, y: 0 })
      const ports = getNodePorts(node)
      expect(ports.some((port) => port.direction === 'in')).toBe(true)
      expect(ports.some((port) => port.direction === 'out')).toBe(true)
    }
  })

  it('comic.page has image in and gallery out ports', () => {
    const node = createNodeFromType('comic.page', { x: 0, y: 0 })
    const ports = getNodePorts(node)
    expect(ports.map((port) => [port.id, port.direction, port.dataType])).toEqual([
      ['in-image', 'in', 'image'],
      ['in-video', 'in', 'video'],
      ['out', 'out', 'image'],
      ['out-all', 'out', 'images']
    ])
  })

  it('model.pose takes a 3D model and outputs a posed model', () => {
    const node = createNodeFromType('model.pose', { x: 0, y: 0 })
    const ports = getNodePorts(node)
    expect(ports.map((port) => [port.id, port.direction, port.dataType])).toEqual([
      ['in-model', 'in', 'model'],
      ['in-text', 'in', 'text'],
      ['out', 'out', 'model'],
      ['out-all', 'out', 'model']
    ])
  })

  it('director generate node exposes panorama + model inputs and shot outputs', () => {
    const node = createNodeFromType('asset.motion', { x: 0, y: 0 })
    const ports = getNodePorts(node)
    const inPorts = ports.filter((port) => port.direction === 'in')
    expect(inPorts.map((port) => [port.id, port.dataType])).toEqual([
      ['in-panorama', 'image'],
      ['in-model', 'model']
    ])
    expect(ports.some((port) => port.direction === 'out')).toBe(true)
  })

  it('asset reference nodes only expose output ports', () => {
    const node = createNodeFromType(
      'asset.image',
      { x: 0, y: 0 },
      {
        assetId: '00000000-0000-4000-8000-000000000001',
        assetType: 'image',
        params: { assetRef: true }
      }
    )
    const ports = getNodePorts(node)
    expect(ports.every((port) => port.direction === 'out')).toBe(true)
  })
})
