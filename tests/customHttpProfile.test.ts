import { describe, expect, it } from 'vitest'
import {
  normalizeCustomHttpProfile,
  type CustomHttpProfile
} from '../src/shared/modelProviders/custom/httpProfile'
import { customProviderModalities } from '../src/shared/modelProviders/custom/modelCapabilities'
import { normalizeModelsSettings } from '../src/shared/modelProvider'
import {
  getStaticCatalogForProvider,
  resolveStaticCapabilitiesForProvider
} from '../src/shared/modelProviders/staticCatalogRegistry'

const PROFILE: CustomHttpProfile = {
  modalities: ['image'],
  models: [
    {
      id: 'demo-image-a',
      name: 'Demo Image A',
      capabilities: {
        supported_parameters: {
          aspect_ratio: { values: ['1:1', '16:9'] },
          resolution: { values: ['1K', '2K'] }
        }
      }
    },
    { id: 'demo-image-b', name: 'demo-image-b' }
  ],
  auth: { header: 'X-Api-Key', scheme: '' },
  response: {
    successPath: 'code',
    successValue: 0,
    errorCodePath: 'code',
    errorMessagePath: 'message'
  },
  image: {
    submit: {
      method: 'POST',
      path: '/v1/jobs',
      encoding: 'form',
      fields: {
        model: { from: 'model' },
        prompt: { from: 'prompt' },
        resolution: { from: 'resolution', default: '1k', transform: 'lowercase' },
        ratio: { from: 'aspectRatio', default: '1:1', omitIfValues: ['Auto'] },
        refs: { from: 'inputReferences', encode: 'json', omitIfEmpty: true, onlyHttpUrls: true }
      }
    },
    query: {
      method: 'POST',
      path: '/v1/jobs/query',
      encoding: 'form',
      fields: {
        model: { from: 'model' },
        job: { from: 'taskId' }
      }
    },
    taskIdPath: 'data.job_id',
    resultUrlsPath: 'data.outputs',
    pollIntervalMs: 50,
    maxAttempts: 10
  }
}

describe('normalizeCustomHttpProfile', () => {
  it('keeps a valid data-driven profile round-trip', () => {
    const normalized = normalizeCustomHttpProfile(PROFILE)
    expect(normalized).toEqual(PROFILE)
  })

  it('drops invalid entries and unsupported modalities', () => {
    const normalized = normalizeCustomHttpProfile({
      modalities: ['image', 'video', 'image', 123],
      models: [{ id: '  ' }, { id: 'm1', name: '' }, { id: 'm1', name: 'dup' }],
      auth: { header: ' X-Key ', scheme: ' Token ' },
      image: {
        submit: { path: '/submit', fields: { a: { from: 'prompt' }, b: { from: 'bad' } } },
        query: { path: '/query' },
        taskIdPath: 'data.id',
        resultUrlsPath: 'data.urls',
        pollIntervalMs: 0,
        maxAttempts: -1
      }
    })
    expect(normalized?.modalities).toEqual(['image'])
    expect(normalized?.models).toEqual([{ id: 'm1', name: 'm1' }])
    expect(normalized?.auth).toEqual({ header: 'X-Key', scheme: 'Token' })
    expect(normalized?.image?.submit.method).toBe('POST')
    expect(normalized?.image?.submit.encoding).toBe('json')
    expect(normalized?.image?.submit.fields).toEqual({ a: { from: 'prompt' } })
    expect(normalized?.image?.pollIntervalMs).toBeUndefined()
    expect(normalized?.image?.maxAttempts).toBeUndefined()
  })

  it('drops image config missing required paths', () => {
    expect(
      normalizeCustomHttpProfile({
        image: { submit: { path: '/submit' }, query: { path: '/query' } }
      })?.image
    ).toBeUndefined()
  })

  it('returns undefined for non-object input', () => {
    expect(normalizeCustomHttpProfile(null)).toBeUndefined()
    expect(normalizeCustomHttpProfile('x')).toBeUndefined()
  })
})

describe('custom http profile integration', () => {
  it('exposes only configured supported modalities', () => {
    expect(customProviderModalities({ apiStyle: 'http', customHttp: undefined })).toEqual(['image'])
    expect(customProviderModalities({ apiStyle: 'http', customHttp: PROFILE })).toEqual(['image'])
    expect(
      customProviderModalities({
        apiStyle: 'http',
        customHttp: { modalities: [] }
      })
    ).toEqual([])
  })

  it('serves static catalog and capability lookup from the profile', () => {
    const models = getStaticCatalogForProvider('custom', 'image', {
      apiStyle: 'http',
      customHttp: PROFILE
    })
    expect(models.map((m) => m.id)).toEqual(['demo-image-a', 'demo-image-b'])
    expect(models[0]?.capabilities).toEqual(PROFILE.models?.[0]?.capabilities)
    expect(
      getStaticCatalogForProvider('custom', 'text', {
        apiStyle: 'http',
        customHttp: PROFILE
      })
    ).toEqual([])

    expect(
      resolveStaticCapabilitiesForProvider('custom', 'demo-image-a', 'image', undefined, {
        apiStyle: 'http',
        customHttp: PROFILE
      })
    ).toEqual(PROFILE.models?.[0]?.capabilities)
    expect(
      resolveStaticCapabilitiesForProvider('custom', 'unknown', 'image', undefined, {
        apiStyle: 'http',
        customHttp: PROFILE
      })
    ).toBeUndefined()
  })

  it('preserves the profile through models settings normalization', () => {
    const normalized = normalizeModelsSettings({
      providers: [
        {
          id: 'p1',
          providerKind: 'custom',
          apiStyle: 'http',
          apiKey: 'k',
          baseUrl: 'https://endpoint.example',
          customHttp: PROFILE,
          enabled: true
        }
      ]
    })
    expect(normalized.providers[0]?.apiStyle).toBe('http')
    expect(normalized.providers[0]?.customHttp).toEqual(PROFILE)
  })
})
