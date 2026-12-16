import { describe, expect, it } from 'vitest'
import type { CustomHttpProfile } from '../src/shared/modelProviders/custom/httpProfile'
import {
  buildCustomHttpProfileFromDraft,
  createCustomHttpProfileDraft,
  createEmptyCustomHttpFieldDraft,
  customHttpDraftToPayload,
  parseCustomHttpPrimitiveInput,
  parseCustomHttpPrimitiveListInput,
  parseCustomHttpProfileJson,
  previewCustomHttpRequestFields,
  summarizeCustomHttpProfile,
  formatCustomHttpPrimitiveInput
} from '../src/shared/modelProviders/custom/httpProfileForm'

const PROFILE: CustomHttpProfile = {
  modalities: ['image'],
  models: [
    {
      id: 'image-a',
      name: 'Image A',
      capabilities: {
        supported_parameters: {
          aspect_ratio: { values: ['1:1', '16:9'] }
        }
      }
    },
    { id: 'image-b', name: 'image-b' }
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
        resolution: {
          from: 'resolution',
          default: '1K',
          transform: 'lowercase',
          omitIfValues: ['Auto', 1, true]
        },
        mode: { literal: 'generate' },
        refs: {
          from: 'inputReferences',
          encode: 'json',
          omitIfEmpty: true,
          onlyHttpUrls: true
        }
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

describe('customHttpProfileForm · draft conversion', () => {
  it('round-trips a complete profile through the form draft', () => {
    const draft = createCustomHttpProfileDraft(PROFILE)
    const result = buildCustomHttpProfileFromDraft(draft)
    expect(result.issues).toEqual([])
    expect(result.profile).toEqual(PROFILE)
  })

  it('parses primitive and list inputs', () => {
    expect(parseCustomHttpPrimitiveInput('')).toBeUndefined()
    expect(parseCustomHttpPrimitiveInput('0')).toBe(0)
    expect(parseCustomHttpPrimitiveInput('1.5')).toBe(1.5)
    expect(parseCustomHttpPrimitiveInput('true')).toBe(true)
    expect(parseCustomHttpPrimitiveInput('false')).toBe(false)
    expect(parseCustomHttpPrimitiveInput('007')).toBe('007')
    expect(parseCustomHttpPrimitiveInput('"007"')).toBe('007')
    expect(formatCustomHttpPrimitiveInput('true')).toBe('"true"')
    expect(formatCustomHttpPrimitiveInput('plain')).toBe('plain')
    expect(parseCustomHttpPrimitiveListInput('Auto, 1, true')).toEqual(['Auto', 1, true])
    expect(parseCustomHttpPrimitiveListInput('["a,b", 2]')).toEqual(['a,b', 2])
  })

  it('reports missing image paths and field errors', () => {
    const draft = createCustomHttpProfileDraft(undefined)
    const issue = createEmptyCustomHttpFieldDraft()
    draft.submit.fields = [{ ...issue, name: '' }]
    draft.query.fields = [{ ...issue, name: 'x', from: 'prompt', literalText: 'hi' }]
    const codes = buildCustomHttpProfileFromDraft(draft).issues.map((item) => item.code)
    expect(codes).toContain('missingSubmitPath')
    expect(codes).toContain('missingQueryPath')
    expect(codes).toContain('missingTaskIdPath')
    expect(codes).toContain('missingResultUrlsPath')
    expect(codes).toContain('missingFieldName')
    expect(codes).toContain('fieldSourceConflict')
  })

  it('validates models and polling values', () => {
    const draft = createCustomHttpProfileDraft(PROFILE)
    draft.models.push({ ...draft.models[0]!, key: 'dup' })
    draft.models.push({ key: 'bad-caps', id: 'bad', name: '', capabilitiesJson: '[]' })
    draft.pollIntervalMsText = '0'
    draft.maxAttemptsText = 'abc'
    const codes = buildCustomHttpProfileFromDraft(draft).issues.map((item) => item.code)
    expect(codes).toContain('duplicateModelId')
    expect(codes).toContain('invalidCapabilities')
    expect(codes).toContain('invalidPollInterval')
    expect(codes).toContain('invalidMaxAttempts')
  })
})

describe('customHttpProfileForm · JSON and preview', () => {
  it('parses valid profile JSON and rejects incomplete profiles', () => {
    const parsed = parseCustomHttpProfileJson(JSON.stringify(PROFILE))
    expect(parsed.profile).toEqual(PROFILE)
    expect(parseCustomHttpProfileJson('{bad').error).toBe('invalidJson')
    expect(
      parseCustomHttpProfileJson(
        JSON.stringify({ image: { submit: { path: '/a' }, query: { path: '/b' } } })
      ).error
    ).toBe('invalidProfile')
  })

  it('previews mapped request fields using sample variables', () => {
    const payload = customHttpDraftToPayload(createCustomHttpProfileDraft(PROFILE))
    const fields = previewCustomHttpRequestFields(payload.image?.submit)
    expect(fields).toEqual({
      model: 'demo-model',
      prompt: 'A cat sitting on a windowsill',
      resolution: '1024x1024',
      mode: 'generate',
      refs: '["https://example.com/reference.png"]'
    })
  })

  it('summarizes configured and unconfigured profiles', () => {
    expect(summarizeCustomHttpProfile(PROFILE)).toEqual({
      configured: true,
      submitMethod: 'POST',
      submitPath: '/v1/jobs',
      queryMethod: 'POST',
      queryPath: '/v1/jobs/query',
      modelCount: 2
    })
    expect(summarizeCustomHttpProfile(undefined)).toEqual({
      configured: false,
      submitMethod: 'POST',
      submitPath: '',
      queryMethod: 'POST',
      queryPath: '',
      modelCount: 0
    })
  })
})
