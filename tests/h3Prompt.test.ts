import { describe, expect, it, vi } from 'vitest'
import type { FilmShot } from '../src/shared/graph/film/storyboard'
import {
  H3_I2VA_ALIGNMENT,
  buildH3FallbackPrompt,
  buildH3PromptSpec,
  buildH3UserPrompt,
  cleanH3PromptText,
  composeH3InstructionPrompt,
  composeH3VideoPrompt,
  fl2vaAlignmentLine,
  formatH3Time,
  h3ShotFromInstruction,
  h3PromptInputHash,
  isH3VideoModelName,
  validateH3Prompt
} from '../src/shared/graph/film/h3Prompt'

function makeShot(over: Partial<FilmShot> = {}): FilmShot {
  return {
    id: 'S1-1',
    order: 1,
    sceneId: 'sc1',
    title: 'Counter',
    shotSize: 'MS',
    angle: 'eye level',
    cameraMove: 'Push In',
    durationSec: 5,
    characters: ['Lin Wan'],
    location: 'a corner shop',
    props: ['phone'],
    action: 'Lin Wan lifts the phone and stares at the screen',
    dialogue: [],
    sound: 'Rain taps on the awning',
    transition: 'cut',
    imagePrompt: 'keyframe prompt',
    videoPrompt: 'video prompt',
    status: 'approved',
    ...over
  }
}

const dialogue = [
  {
    speaker: 'Lin Wan',
    line: '你好，欢迎光临。',
    tone: 'warm',
    mode: 'spoken' as const,
    startSec: 1.2,
    endSec: 2.4
  },
  { speaker: 'Lin Wan', line: '这次换我来说。', mode: 'vo' as const, startSec: 3, endSec: 4 },
  { speaker: 'Chen Mo', line: 'Ready when you are.', startSec: 0.3, endSec: 1.0 }
]

describe('isH3VideoModelName', () => {
  it('matches MiniMax-H3 model names only', () => {
    expect(isH3VideoModelName('MiniMax-H3')).toBe(true)
    expect(isH3VideoModelName('minimax_h3_t2v')).toBe(true)
    expect(isH3VideoModelName('h3-director')).toBe(true)
    expect(isH3VideoModelName('seedance-2.0')).toBe(false)
    expect(isH3VideoModelName('kling2.1')).toBe(false)
    expect(isH3VideoModelName(undefined)).toBe(false)
  })
})

describe('formatH3Time', () => {
  it('formats MM:SS.mmm', () => {
    expect(formatH3Time(0)).toBe('00:00.000')
    expect(formatH3Time(1.2)).toBe('00:01.200')
    expect(formatH3Time(65.4321)).toBe('01:05.432')
    expect(formatH3Time(-3)).toBe('00:00.000')
  })
})

describe('buildH3PromptSpec', () => {
  it('sorts dialogue by start, assigns speaker ids by first vocal event and tags language', () => {
    const spec = buildH3PromptSpec(makeShot({ dialogue }), 'i2va')
    expect(spec.dialogue.map((d) => d.speakerId)).toEqual(['S1', 'S2', 'S2'])
    expect(spec.dialogue.map((d) => d.languageTag)).toEqual(['[English]', '[Chinese]', '[Chinese]'])
    expect(spec.dialogue.map((d) => d.mode)).toEqual(['spoken', 'spoken', 'vo'])
    expect(spec.dialogue[1].startSec).toBe(1.2)
  })
})

describe('validateH3Prompt', () => {
  const shot = makeShot({ dialogue })

  it('accepts the deterministic I2VA and Ref2VA fallback prompts', () => {
    for (const mode of ['i2va', 'ref2va'] as const) {
      const spec = buildH3PromptSpec(shot, mode)
      const prompt = buildH3FallbackPrompt(shot, spec, {
        previzVideoSpec: 'Slow push in to a medium close-up.'
      })
      expect(validateH3Prompt(prompt, spec)).toEqual([])
    }
  })

  it('ref2va fallback keeps a single style lead and no doubled periods', () => {
    const spec = buildH3PromptSpec(shot, 'ref2va')
    const prompt = buildH3FallbackPrompt(shot, spec, {
      previzVideoSpec: 'Slow push in to a medium close-up.'
    })
    const detailed = prompt.split('detailed_description:\n')[1]!.split('\n\n')[0]!
    expect(detailed.match(/Live-action, cinematic\./g)).toHaveLength(1)
    expect(detailed).toContain('Live-action, cinematic. [Shot 1]')
    expect(detailed).not.toContain('close-up..')
    expect(validateH3Prompt(prompt, spec)).toEqual([])
  })

  it('rejects bad skeletons', () => {
    const spec = buildH3PromptSpec(shot, 'i2va')
    const good = buildH3FallbackPrompt(shot, spec)
    expect(validateH3Prompt('', spec)).toEqual(['empty prompt'])
    expect(
      validateH3Prompt(good.replace(H3_I2VA_ALIGNMENT, 'wrong line'), spec).join(' ')
    ).toContain('line 1 must be exactly')
    expect(validateH3Prompt(`${good}\n<Picture 2>`, spec).join(' ')).toContain('<Picture 2+>')
    expect(validateH3Prompt(`${good}\n{{Mixed 1}}`, spec).join(' ')).toContain(
      'template placeholders'
    )
    expect(validateH3Prompt(`${good}\n[Shot 2] later`, spec).join(' ')).toContain('only [Shot 1]')
  })

  it('rejects altered, missing or duplicate dialogue', () => {
    const spec = buildH3PromptSpec(shot, 'i2va')
    const good = buildH3FallbackPrompt(shot, spec)
    expect(validateH3Prompt(good.replace('你好，欢迎光临。', '你好'), spec).join(' ')).toContain(
      '<d>'
    )
    expect(validateH3Prompt(`${good}\n你好，欢迎光临。`, spec).join(' ')).toContain(
      'only inside its own <d>'
    )
    const noD = good.replace(/<d>\[Chinese\] 这次换我来说。<\/d>/, '')
    expect(validateH3Prompt(noD, spec).join(' ')).toContain('expected exactly 3')
  })

  it('rejects voiceover lines written as on-screen speech or without the closed-lips clause', () => {
    const spec = buildH3PromptSpec(shot, 'i2va')
    const good = buildH3FallbackPrompt(shot, spec)
    const asSpoken = good.replace('says in an off-screen voiceover', 'says')
    expect(validateH3Prompt(asSpoken, spec).join(' ')).toContain('off-screen voiceover')
    const noLips = good.replace(" while Lin Wan's lips remain completely closed.", '')
    expect(validateH3Prompt(noLips, spec).join(' ')).toContain('lips remain completely closed')
  })

  it('rejects CJK prose outside <d> and quotes', () => {
    const spec = buildH3PromptSpec(shot, 'i2va')
    const good = buildH3FallbackPrompt(shot, spec)
    expect(validateH3Prompt(good.replace('Rain taps', '雨声 taps'), spec).join(' ')).toContain(
      'English'
    )
  })
})

describe('inner thought dialogue', () => {
  const shot = makeShot({
    dialogue: [
      { speaker: 'Chen Mo', line: '不是现在。', mode: 'inner' as const, startSec: 0.5, endSec: 1.6 }
    ]
  })

  it('accepts the deterministic fallback and rejects on-screen phrasing', () => {
    const spec = buildH3PromptSpec(shot, 'i2va')
    expect(spec.dialogue[0].mode).toBe('inner')
    const good = buildH3FallbackPrompt(shot, spec)
    expect(validateH3Prompt(good, spec)).toEqual([])
    const asSpoken = good.replace('says in an off-screen voiceover', 'says')
    expect(validateH3Prompt(asSpoken, spec).join(' ')).toContain('off-screen voiceover')
    const noLips = good.replace(" while Lin Wan's lips remain completely closed.", '')
    expect(validateH3Prompt(noLips, spec).join(' ')).toContain('lips remain completely closed')
  })
})

describe('composeH3VideoPrompt', () => {
  const shot = makeShot({ dialogue })
  const spec = buildH3PromptSpec(shot, 'i2va')
  const valid = buildH3FallbackPrompt(shot, spec)

  it('falls back to the deterministic skeleton without a text model', async () => {
    const res = await composeH3VideoPrompt({ mode: 'i2va', shot })
    expect(res.source).toBe('fallback')
    expect(validateH3Prompt(res.prompt, spec)).toEqual([])
  })

  it('accepts a valid model answer on the first try', async () => {
    const generateText = vi.fn(async () => ({ text: valid }))
    const res = await composeH3VideoPrompt({ mode: 'i2va', shot, generateText })
    expect(generateText).toHaveBeenCalledTimes(1)
    expect(res.source).toBe('llm')
    expect(res.prompt).toBe(valid)
    const call = generateText.mock.calls[0][0] as { prompt: string; system?: string }
    expect(call.prompt).toContain('你好，欢迎光临。')
    expect(call.prompt).toContain('00:01.200')
    expect(call.system).toContain('<d>')
  })

  it('runs one repair round when the first answer fails validation', async () => {
    const generateText = vi
      .fn()
      .mockResolvedValueOnce({ text: 'broken answer' })
      .mockResolvedValueOnce({ text: valid })
    const res = await composeH3VideoPrompt({ mode: 'i2va', shot, generateText })
    expect(generateText).toHaveBeenCalledTimes(2)
    expect(res.source).toBe('llm-repair')
    expect(res.prompt).toBe(valid)
    const second = generateText.mock.calls[1][0] as { prompt: string }
    expect(second.prompt).toContain('failed the format checks')
    expect(second.prompt).toContain('broken answer')
  })

  it('falls back after the repair round still fails', async () => {
    const generateText = vi.fn(async () => ({ text: 'still broken' }))
    const res = await composeH3VideoPrompt({ mode: 'i2va', shot, generateText })
    expect(generateText).toHaveBeenCalledTimes(2)
    expect(res.source).toBe('fallback')
    expect(res.issues.length).toBeGreaterThan(0)
    expect(res.prompt).toContain(H3_I2VA_ALIGNMENT)
  })

  it('falls back on a model error but rethrows abort errors', async () => {
    const failing = vi.fn(async () => {
      throw new Error('boom')
    })
    const res = await composeH3VideoPrompt({ mode: 'i2va', shot, generateText: failing })
    expect(res.source).toBe('fallback')
    expect(res.issues).toEqual(['boom'])

    const aborting = vi.fn(async () => {
      const err = new Error('aborted')
      err.name = 'AbortError'
      throw err
    })
    await expect(
      composeH3VideoPrompt({ mode: 'i2va', shot, generateText: aborting })
    ).rejects.toThrow('aborted')
  })
})

describe('h3PromptInputHash and cleaning', () => {
  it('changes when dialogue or shot content changes', () => {
    const shot = makeShot({ dialogue })
    const base = h3PromptInputHash(shot, { mode: 'i2va' })
    expect(h3PromptInputHash(makeShot({ dialogue }), { mode: 'i2va' })).toBe(base)
    expect(h3PromptInputHash(makeShot({ dialogue }), { mode: 'ref2va' })).not.toBe(base)
    const changed = makeShot({ dialogue: [{ speaker: 'A', line: 'changed', startSec: 0 }] })
    expect(h3PromptInputHash(changed, { mode: 'i2va' })).not.toBe(base)
  })

  it('strips code fences and exposes verbatim lines in the user prompt', () => {
    expect(cleanH3PromptText('```\nhello\n```')).toBe('hello')
    const spec = buildH3PromptSpec(makeShot({ dialogue }), 'ref2va')
    const userPrompt = buildH3UserPrompt({ shot: makeShot({ dialogue }), spec })
    expect(userPrompt).toContain('Ref2VA')
    expect(userPrompt).toContain('你好，欢迎光临。')
  })
})

describe('H3 T2VA / FL2VA grammar', () => {
  it('T2VA has three sections and no alignment line', () => {
    const spec = buildH3PromptSpec(makeShot(), 't2va')
    const prompt = buildH3FallbackPrompt(makeShot(), spec)
    expect(prompt.startsWith('integrated_multimodal_description:')).toBe(true)
    expect(prompt).not.toContain('<Picture 1>')
    expect(validateH3Prompt(prompt, spec)).toEqual([])
  })

  it('FL2VA starts with the picture alignment line and cites both frames', () => {
    const spec = buildH3PromptSpec(makeShot({ durationSec: 6 }), 'fl2va')
    const prompt = buildH3FallbackPrompt(makeShot({ durationSec: 6 }), spec)
    const first = prompt.split('\n')[0]
    expect(first).toBe(fl2vaAlignmentLine(6))
    expect(first).toContain('6.00-second mark')
    expect(prompt).toContain('<Picture 1>')
    expect(prompt).toContain('<Picture 2>')
    expect(validateH3Prompt(prompt, spec)).toEqual([])
  })

  it('FL2VA rejects a picture alignment line that does not match the duration', () => {
    const spec = buildH3PromptSpec(makeShot({ durationSec: 6 }), 'fl2va')
    const prompt = buildH3FallbackPrompt(makeShot({ durationSec: 6 }), spec)
    const wrong = prompt.replace(fl2vaAlignmentLine(6), fl2vaAlignmentLine(5))
    expect(validateH3Prompt(wrong, spec).length).toBeGreaterThan(0)
  })
})

describe('h3ShotFromInstruction', () => {
  it('turns timed beats and quoted dialogue into a pseudo shot', () => {
    const shot = h3ShotFromInstruction({
      durationSec: 8,
      instruction: [
        '雨夜，旧公寓楼下，林晚穿着米色风衣，撑一把黑伞。',
        '0-2秒：她停步，抬眼看楼上的窗户。',
        '2-4秒：她低声说：“其实我一直都知道。”',
        '4-6秒：她笑了一下，把伞微微抬起。',
        '6-8秒：画面定格在她转身的侧影上。'
      ].join('\n')
    })
    expect(shot.durationSec).toBe(8)
    expect(shot.characters).toEqual(['林晚'])
    expect(shot.dialogue).toHaveLength(1)
    expect(shot.dialogue[0]).toMatchObject({
      speaker: '林晚',
      line: '其实我一直都知道。',
      startSec: 2,
      endSec: 4
    })
    expect(shot.action).toContain('她停步')
  })

  it('names the speaker from the cast hint when the line has no label', () => {
    const shot = h3ShotFromInstruction({ instruction: '一个男人站在窗前，说：“别走。”' })
    expect(shot.dialogue[0]).toMatchObject({ speaker: '一个男人', line: '别走。' })
  })

  it('keeps every quoted line of one beat and splits the beat between them', () => {
    const shot = h3ShotFromInstruction({
      durationSec: 10,
      instruction:
        '雨夜，林晚撑着黑伞。0-6秒：林晚开口说道：“其实我一直都知道”，陈默应和道：“那就别走”。'
    })
    expect(shot.dialogue).toHaveLength(2)
    expect(shot.dialogue[0]).toMatchObject({ speaker: '林晚', line: '其实我一直都知道' })
    expect(shot.dialogue[1]).toMatchObject({ speaker: '陈默', line: '那就别走' })
    expect(shot.dialogue[0]!.startSec).toBe(0)
    expect(shot.dialogue[1]!.startSec).toBe(3)
  })
})

describe('composeH3InstructionPrompt', () => {
  it('keeps the spoken line verbatim and returns a valid I2VA prompt via the text model', async () => {
    const generateText = vi.fn(async () => ({
      text: [
        H3_I2VA_ALIGNMENT,
        '',
        'integrated_multimodal_description: [Shot 1] Live-action, cinematic. A woman in a beige trench coat holds a black umbrella in the rain. She stops and lifts her gaze to the lit windows above. She (S1) says softly: <d>[Chinese] 其实我一直都知道。</d>',
        '',
        'overall_soundscape: Steady rain on the umbrella, distant traffic.',
        '',
        'non_diegetic_music: N/A'
      ].join('\n')
    }))
    const res = await composeH3InstructionPrompt({
      mode: 'i2va',
      shotInput: { instruction: '2-4秒：她低声说：“其实我一直都知道。”', durationSec: 5 },
      generateText
    })
    expect(res.issues).toEqual([])
    expect(res.source).toBe('llm')
    expect(res.prompt).toContain('<d>[Chinese] 其实我一直都知道。</d>')
    const shotInput = { instruction: '2-4秒：她低声说：“其实我一直都知道。”', durationSec: 5 }
    expect(
      validateH3Prompt(res.prompt, buildH3PromptSpec(h3ShotFromInstruction(shotInput), 'i2va'))
    ).toEqual([])
  })

  it('returns a deterministic fallback prompt without a text model', async () => {
    const res = await composeH3InstructionPrompt({
      mode: 't2va',
      shotInput: { instruction: '0-3秒：男人推开门，说：“我回来了。”', durationSec: 3 }
    })
    expect(res.source).toBe('fallback')
    expect(res.prompt.startsWith('integrated_multimodal_description:')).toBe(true)
    expect(res.prompt).toContain('<d>[Chinese] 我回来了。</d>')
  })
})
