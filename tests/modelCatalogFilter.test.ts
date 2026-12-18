import { describe, expect, it } from 'vitest'
import { createModelMatcher } from '../src/renderer/src/components/settings/modelCatalogFilter'

const google = { providerKind: 'google' } as const
const gateway = { providerKind: 'custom', apiStyle: 'gemini' } as const
const models = [
  { id: 'gemini-nano-banana-3', name: 'Nano Banana 3' },
  { id: 'models/gemini-nano-banana-2.1', name: 'Nano Banana 2.1' },
  { id: 'gemini-3-pro-image', name: 'Gemini 3 Pro Image (Nano Banana Pro)' }
]

describe('图片目录筛选', () => {
  it.each([google, gateway])(
    '官方与自定义 Gemini 兼容不同的模型名称写法 ($providerKind)',
    (provider) => {
      const search = (query: string) => models.filter(createModelMatcher(provider, 'image', query))
      expect(search('  MODELS/Gemini-Nano-Banana-3 ')).toEqual([models[0]])
      expect(search('nanobanana3')).toEqual([models[0]])
      expect(search('Nano Banana 2.1')).toEqual([models[1]])
      expect(search('gemini_nano banana-21')).toEqual([models[1]])
      expect(search('Nano‑Banana ２．１')).toEqual([models[1]])
      expect(search('nano-banana-pro')).toEqual([models[2]])
      expect(search('banana-4')).toEqual([])
      expect(search('   ')).toEqual(models)
    }
  )

  it('其他端点及非图片目录仍按名称和原始 ID 的子串匹配', () => {
    const custom = { providerKind: 'custom', apiStyle: 'openai' } as const
    expect(models.filter(createModelMatcher(custom, 'image', 'nanobanana'))).toEqual([])
    expect(models.filter(createModelMatcher(google, 'text', 'nanobanana'))).toEqual([])
    expect(models.filter(createModelMatcher(custom, 'image', 'NANO BANANA PRO'))).toEqual([
      models[2]
    ])
    expect(models.filter(createModelMatcher(google, 'image', '.'))).toEqual([models[1]])
  })
})
