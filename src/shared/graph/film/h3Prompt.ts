/**
 * MiniMax-H3 video prompt composer for AIAE film shots (T2VA / I2VA / FL2VA / Ref2VA).
 *
 * MiniMax-H3 expects a strict prompt skeleton (base-en.txt / ref-en.txt of the H3 prompt skill):
 * - T2VA (text only): three sections, no alignment line;
 * - I2VA (first frame only): fixed alignment line, blank line, then
 *   integrated_multimodal_description / overall_soundscape / non_diegetic_music;
 * - FL2VA (first + last frame): picture alignment line naming Picture 1 and Picture 2, then the
 *   three sections;
 * - Ref2VA (first frame + reference video): six sections
 *   subject_definitions / summary / retention_analysis / detailed_description /
 *   overall_soundscape / non_diegetic_music;
 * - every dialogue line is copied verbatim into `<d>[Language] ...</d>` in spoken order; a
 *   voiceover line needs "says in an off-screen voiceover" before it and a clause after it
 *   saying the on-screen character's lips remain completely closed.
 *
 * The composer asks the text model to rewrite the storyboard shot into that format, validates
 * the result (plus one repair attempt), and falls back to a deterministic prompt with the same
 * skeleton and verbatim `<d>` lines when no text model is available or validation still fails.
 */
import type { FilmCastEntry, FilmShot, FilmStoryboard } from './storyboard'

export const H3_PROMPT_VERSION = 1

/** Exact first line required by MiniMax-H3 I2VA prompts. */
export const H3_I2VA_ALIGNMENT =
  'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.'

/**
 * Prompt grammar of MiniMax-H3 (one continuous shot):
 * - t2va   text only, no reference alignment line
 * - i2va   first frame only
 * - fl2va  first frame + last frame
 * - ref2va first frame + reference video (3D previz)
 */
export type H3PromptMode = 't2va' | 'i2va' | 'fl2va' | 'ref2va'

const I2VA_SECTIONS = [
  'integrated_multimodal_description',
  'overall_soundscape',
  'non_diegetic_music'
] as const
const REF2VA_SECTIONS = [
  'subject_definitions',
  'summary',
  'retention_analysis',
  'detailed_description',
  'overall_soundscape',
  'non_diegetic_music'
] as const

const H3_MODE_LABEL: Record<H3PromptMode, string> = {
  t2va: 'T2VA (text only)',
  i2va: 'I2VA (first frame only)',
  fl2va: 'FL2VA (first frame + last frame)',
  ref2va: 'Ref2VA (first frame + reference video)'
}

/** CJK ideographs / kana / hangul (choose the [Chinese] vs [English] dialogue tag). */
const CJK_TEXT_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/
/** CJK characters plus full-width punctuation (forbidden in prose outside <d> / quotes). */
const CJK_LEAK_RE =
  /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af\u3000-\u303f\uff01-\uff60]/
/** Visible on-screen text may stay verbatim inside quotes. */
const QUOTED_SPAN_RE =
  /"[^"\n]*"|\u201c[^\u201d\n]*\u201d|\u300c[^\u300d\n]*\u300d|\u300e[^\u300f\n]*\u300f/g

const SPEECH_VERB_RE =
  /\b(?:says?|saying|said|speaks?|speaking|spoke|whispers?|whispered|murmurs?|murmured|mutters?|muttered|asks?|asked|replies|replied|answers?|answered|exclaims?|exclaimed|shouts?|shouted|calls?|called|adds?|added|continues?|continued|responds?|responded|stammers?|stammered|mumbles?|mumbled|snaps?|snapped|sighs?|sighed|begins?|began|declares?|declared)\b/i

export interface H3DialogueEntry {
  index: number
  speaker: string
  speakerId: string
  mode: 'spoken' | 'vo' | 'inner'
  line: string
  languageTag: '[Chinese]' | '[English]'
  startSec: number
  endSec: number
  tone: string
}

export interface H3PromptSpec {
  mode: H3PromptMode
  durationSec: number
  dialogue: H3DialogueEntry[]
}

export interface H3PromptHashInput {
  mode: H3PromptMode
  storyboard?: Pick<FilmStoryboard, 'style' | 'genreId'> | null
  castRefs?: readonly FilmCastEntry[]
  prevShot?: FilmShot | null
  previzVideoSpec?: string
}

export interface H3TextCallInput {
  prompt: string
  system?: string
  model?: string
  providerInstanceId?: string
}

export type H3GenerateText = (input: H3TextCallInput) => Promise<{ text: string }>

export interface ComposeH3VideoPromptInput extends H3PromptHashInput {
  shot: FilmShot
  model?: string
  providerInstanceId?: string
  generateText?: H3GenerateText
  checkAbort?: () => void
}

export interface H3PromptResult {
  mode: H3PromptMode
  prompt: string
  source: 'llm' | 'llm-repair' | 'fallback'
  /** Validation errors of the last rejected draft (empty on success). */
  issues: string[]
  inputHash: string
}

/** True when the selected video model is a MiniMax-H3 checkpoint. */
export function isH3VideoModelName(model: string | undefined | null): boolean {
  const m = (model ?? '').trim().toLowerCase()
  if (!m) return false
  return /minimax[\s._-]*h3|(^|[^a-z0-9])h3([^a-z0-9]|$)/.test(m)
}

/** H3 timestamps are written as MM:SS.mmm. */
export function formatH3Time(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0)
  const totalMs = Math.round(safe * 1000)
  const ms = totalMs % 1000
  const totalSec = Math.floor(totalMs / 1000)
  const mm = Math.floor(totalSec / 60)
  const ss = totalSec % 60
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(3, '0')}`
}

/**
 * FL2VA first line: Picture 2 lands on the last frame. Uses S.SS with two decimals
 * (the H3 guide's own format) instead of MM:SS.mmm.
 */
export function fl2vaAlignmentLine(durationSec: number): string {
  const safe = Math.max(0.1, Number.isFinite(durationSec) ? durationSec : 5)
  const stamp = safe.toFixed(2)
  return `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the ${stamp}-second mark of the target video.`
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

function estimateSpeechSec(line: string): number {
  const cjk = (line.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) ?? []).length
  const other = line.replace(/[\u3400-\u4dbf\u4e00-\u9fff]/g, '').trim().length
  return Math.max(0.8, cjk / 4 + other / 14)
}

function speakerKey(speaker: string): string {
  return speaker.trim().toLowerCase()
}

/**
 * Turn the shot's dialogue lines into the authoritative H3 dialogue table:
 * time order, speaker IDs by first vocal event (S1, S2, ...), language tag.
 */
export function buildH3PromptSpec(shot: FilmShot, mode: H3PromptMode): H3PromptSpec {
  const durationSec =
    Number.isFinite(shot.durationSec) && shot.durationSec > 0 ? shot.durationSec : 5
  const raw = (shot.dialogue ?? []).filter((d) => d && typeof d.line === 'string' && d.line.trim())
  const timed: Array<{ d: (typeof raw)[number]; startSec: number; endSec: number; order: number }> =
    []
  let cursor = 0
  raw.forEach((d, order) => {
    const hasStart = typeof d.startSec === 'number' && Number.isFinite(d.startSec)
    const start = Math.max(0, Math.min(durationSec, hasStart ? (d.startSec as number) : cursor))
    const hasEnd = typeof d.endSec === 'number' && Number.isFinite(d.endSec)
    const est = Math.max(0.6, estimateSpeechSec(d.line))
    const end = Math.max(
      Math.min(durationSec, start + 0.2),
      Math.min(durationSec, hasEnd ? (d.endSec as number) : start + est)
    )
    cursor = end
    timed.push({ d, startSec: round3(start), endSec: round3(end), order })
  })
  timed.sort((a, b) => a.startSec - b.startSec || a.order - b.order)

  const ids = new Map<string, string>()
  const dialogue: H3DialogueEntry[] = timed.map((t, i) => {
    const speaker = (t.d.speaker ?? '').trim() || 'Narrator'
    const key = speakerKey(speaker)
    if (!ids.has(key)) ids.set(key, `S${ids.size + 1}`)
    const line = t.d.line.trim()
    return {
      index: i + 1,
      speaker,
      speakerId: ids.get(key)!,
      mode: t.d.mode === 'vo' ? 'vo' : t.d.mode === 'inner' ? 'inner' : 'spoken',
      line,
      languageTag: CJK_TEXT_RE.test(line) ? '[Chinese]' : '[English]',
      startSec: t.startSec,
      endSec: t.endSec,
      tone: (t.d.tone ?? '').trim()
    }
  })
  return { mode, durationSec: round3(durationSec), dialogue }
}

function h3Hash(text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16)}-${h2.toString(16)}`
}

/**
 * Fingerprint of everything that influences the H3 prompt. When it stays the same across
 * renders the cached prompt is reused; when the shot text/dialogue/refs change it is rebuilt.
 */
export function h3PromptInputHash(shot: FilmShot, input: H3PromptHashInput): string {
  const payload = {
    v: H3_PROMPT_VERSION,
    mode: input.mode,
    shot: {
      id: shot.id,
      title: shot.title,
      durationSec: shot.durationSec,
      shotSize: shot.shotSize,
      angle: shot.angle,
      focalLength: shot.focalLength ?? '',
      cameraMove: shot.cameraMove,
      characters: shot.characters,
      location: shot.location,
      props: shot.props,
      action: shot.action,
      dialogue: shot.dialogue,
      sound: shot.sound,
      expression: shot.expression ?? '',
      blockingAndPose: shot.blockingAndPose ?? '',
      subjectPosition: shot.subjectPosition ?? '',
      lighting: shot.lighting ?? ''
    },
    style: input.storyboard?.style ?? '',
    genreId: input.storyboard?.genreId ?? '',
    cast: (input.castRefs ?? []).map((c) => [
      c.name,
      c.kind,
      c.stateCode ?? '',
      c.description,
      c.consistencyAnchors ?? []
    ]),
    prev: input.prevShot ? [input.prevShot.id, input.prevShot.action, input.prevShot.sound] : null,
    previz: input.previzVideoSpec ?? ''
  }
  return h3Hash(JSON.stringify(payload))
}

function normText(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

interface SectionSpan {
  name: string
  start: number
  bodyStart: number
  content: string
}

function locateSections(
  text: string,
  names: readonly string[]
): { spans: Map<string, SectionSpan>; errors: string[] } {
  const errors: string[] = []
  const found: SectionSpan[] = []
  for (const name of names) {
    const re = new RegExp(`^${name}[ \\t]*:[ \\t]*`, 'gm')
    const matches = [...text.matchAll(re)]
    if (matches.length === 0) {
      errors.push(`missing section "${name}:"`)
      continue
    }
    if (matches.length > 1) {
      errors.push(`section "${name}:" appears ${matches.length} times; it must appear once`)
      continue
    }
    const m = matches[0]
    const start = m.index ?? 0
    found.push({ name, start, bodyStart: start + m[0].length, content: '' })
  }
  const byName = new Map(found.map((f) => [f.name, f]))
  let prev = -1
  for (const name of names) {
    const f = byName.get(name)
    if (!f) continue
    if (f.start < prev) {
      errors.push(`sections are out of order; required order: ${names.join(' -> ')}`)
      break
    }
    prev = f.start
  }
  const spans = new Map<string, SectionSpan>()
  for (const f of found) {
    let nextStart = text.length
    for (const other of found) {
      if (other.start > f.start && other.start < nextStart) nextStart = other.start
    }
    spans.set(f.name, { ...f, content: text.slice(f.bodyStart, nextStart).trim() })
  }
  return { spans, errors }
}

/**
 * Validate a MiniMax-H3 prompt against the required skeleton and the shot's dialogue spec.
 * Returns human-readable problems (empty array = valid).
 */
export function validateH3Prompt(prompt: string, spec: H3PromptSpec): string[] {
  const errors: string[] = []
  const text = (prompt ?? '').replace(/\r\n/g, '\n').trim()
  if (!text) return ['empty prompt']

  if (/^```/m.test(text) || /```$/.test(text)) {
    errors.push('markdown code fences are not allowed')
  }
  if (text.includes('||')) errors.push('the "||" beat separator is not allowed')
  if (/\{\{|\}\}/.test(text))
    errors.push('template placeholders such as {{Mixed 1}} are not allowed')
  if (spec.mode === 'fl2va') {
    if (/<Picture\s+(?:[3-9]|\d{2,})\b/i.test(text)) {
      errors.push('FL2VA only has <Picture 1> and <Picture 2>; <Picture 3+> is invalid')
    }
  } else if (/<Picture\s+(?:[2-9]|\d{2,})\b/i.test(text)) {
    errors.push('only <Picture 1> exists; <Picture 2+> is invalid')
  }
  if (spec.mode !== 'ref2va' && /<Video\s+\d+/i.test(text)) {
    errors.push('no reference video was provided; <Video N> is invalid')
  } else if (/<Video\s+(?:[2-9]|\d{2,})\b/i.test(text)) {
    errors.push('only <Video 1> exists; <Video 2+> is invalid')
  }
  if (/<Audio\s+\d+/i.test(text))
    errors.push('no audio reference was provided; <Audio N> is invalid')
  if (/<Subject\s+\d+/i.test(text)) {
    errors.push(
      'do not use <Subject N> labels; use character names and only the provided reference labels'
    )
  }
  if (/\[Shot\s+(?:[2-9]|\d{2,})\s*\]/.test(text)) {
    errors.push('only [Shot 1] is allowed (single continuous shot)')
  }
  if (/\[Shot\s+1\]\s*At\b/i.test(text)) {
    errors.push('never place a cut time right after [Shot 1]')
  }

  let spans: Map<string, SectionSpan> = new Map()
  if (spec.mode === 'ref2va') {
    if (text.startsWith(H3_I2VA_ALIGNMENT) || text.startsWith('How the reference pictures align')) {
      errors.push(
        'Ref2VA prompts (with a reference video) must not start with a picture alignment line'
      )
    }
    const located = locateSections(text, REF2VA_SECTIONS)
    errors.push(...located.errors)
    spans = located.spans
  } else {
    const lines = text.split('\n')
    const alignment =
      spec.mode === 'fl2va'
        ? fl2vaAlignmentLine(spec.durationSec)
        : spec.mode === 'i2va'
          ? H3_I2VA_ALIGNMENT
          : ''
    if (alignment) {
      if ((lines[0] ?? '').trim() !== alignment) {
        errors.push(`line 1 must be exactly: ${alignment}`)
      }
      if ((lines[1] ?? '').trim() !== '') {
        errors.push('line 2 must be an empty line after the alignment line')
      }
    } else if (
      lines[0]?.startsWith('How the reference pictures align') ||
      (lines[0] ?? '').trim() === H3_I2VA_ALIGNMENT
    ) {
      errors.push('T2VA prompts (no image) must not start with a picture alignment line')
    }
    const located = locateSections(text, I2VA_SECTIONS)
    errors.push(...located.errors)
    spans = located.spans
  }

  const sec = (name: string): string => spans.get(name)?.content ?? ''
  if (spec.mode === 't2va' || spec.mode === 'i2va' || spec.mode === 'fl2va') {
    const body = sec('integrated_multimodal_description')
    if (body && !body.startsWith('[Shot 1]')) {
      errors.push(
        'integrated_multimodal_description must start with "[Shot 1]" right after the heading'
      )
    }
    if (spec.mode === 'fl2va' && body) {
      if (!/<Picture 1>/.test(body)) {
        errors.push('FL2VA description must cite <Picture 1> as the opening frame')
      }
      if (!/<Picture 2>/.test(body)) {
        errors.push('FL2VA description must cite <Picture 2> as the closing frame')
      }
    }
  } else {
    const defs = sec('subject_definitions')
    if (defs && !/<Picture 1>/.test(defs))
      errors.push('subject_definitions must define <Picture 1>')
    if (defs && !/<Video 1>/.test(defs)) errors.push('subject_definitions must define <Video 1>')
    const summary = sec('summary')
    if (summary) {
      if (!/^\[[^\]]+\]/.test(summary)) {
        errors.push(
          'summary must begin with a bracketed task-type prefix such as [keyframe completion + reference generation]'
        )
      }
      if (!/<Picture 1>/.test(summary) || !/<Video 1>/.test(summary)) {
        errors.push('summary must mention <Picture 1> and <Video 1>')
      }
    }
    const retention = sec('retention_analysis')
    if (retention) {
      const markers = 'fully_preserved|partially_preserved|attribute_transfer|weak_reference'
      for (const label of ['<Picture 1>', '<Video 1>']) {
        const line = retention.split('\n').find((l) => l.includes(label)) ?? ''
        if (!line) {
          errors.push(`retention_analysis is missing a line for ${label}`)
        } else if (!new RegExp(`:\\s*(?:${markers})\\s+-\\s+`).test(line)) {
          errors.push(
            `retention_analysis line for ${label} must use one of fully_preserved / partially_preserved / attribute_transfer / weak_reference`
          )
        }
      }
    }
    const detailed = sec('detailed_description')
    if (detailed) {
      const shotIdx = detailed.indexOf('[Shot 1]')
      if (shotIdx < 0) {
        errors.push('detailed_description must contain "[Shot 1]"')
      } else if (detailed.slice(0, shotIdx).replace(/\s/g, '').length < 20) {
        errors.push('detailed_description must open with a style sentence BEFORE [Shot 1]')
      }
      if (!/<Picture 1>/.test(detailed)) {
        errors.push('detailed_description must cite <Picture 1> as the opening frame')
      }
      if (!/<Video 1>/.test(detailed)) {
        errors.push('detailed_description must cite <Video 1> for camera movement')
      }
    }
  }
  const soundscape = sec('overall_soundscape')
  if (spans.has('overall_soundscape') && (!soundscape || /^N\/A$/i.test(soundscape))) {
    errors.push('overall_soundscape must be a 1-4 sentence English description, not empty or N/A')
  }
  if (spans.has('non_diegetic_music') && !sec('non_diegetic_music')) {
    errors.push('non_diegetic_music must be present (a sentence or N/A)')
  }

  // Dialogue compliance
  const dMatches = [...text.matchAll(/<d>([\s\S]*?)<\/d>/g)]
  const expected = spec.dialogue
  const openD = (text.match(/<d>/g) ?? []).length
  const closeD = (text.match(/<\/d>/g) ?? []).length
  if (openD !== dMatches.length || closeD !== dMatches.length) {
    errors.push('unbalanced <d>...</d> tags')
  }
  if (dMatches.length !== expected.length) {
    errors.push(
      `expected exactly ${expected.length} <d>...</d> dialogue block(s), found ${dMatches.length}`
    )
  }
  const count = Math.min(dMatches.length, expected.length)
  for (let i = 0; i < count; i++) {
    const m = dMatches[i]
    const e = expected[i]
    const wantInside = `${e.languageTag} ${e.line}`
    if (normText(m[1]) !== normText(wantInside)) {
      errors.push(
        `dialogue #${i + 1} inside <d> must be exactly "${wantInside}" (verbatim, with the language tag)`
      )
    }
    const blockStart = m.index ?? 0
    const prevEnd = i > 0 ? (dMatches[i - 1].index ?? 0) + dMatches[i - 1][0].length : 0
    const prefix = text.slice(Math.max(prevEnd, blockStart - 320), blockStart)
    if (!prefix.includes(`(${e.speakerId})`)) {
      errors.push(
        `dialogue #${i + 1} must identify its speaker as (${e.speakerId}) right before the <d> block`
      )
    }
    if (e.mode === 'spoken') {
      if (!SPEECH_VERB_RE.test(prefix)) {
        errors.push(
          `dialogue #${i + 1} is spoken; introduce it with a speech verb such as "says:" before its <d> block`
        )
      }
      if (/off-screen voiceover/i.test(prefix)) {
        errors.push(
          `dialogue #${i + 1} is spoken on screen; it must not be marked as an off-screen voiceover`
        )
      }
    } else if (e.mode === 'vo' || e.mode === 'inner') {
      if (!/says in an off-screen voiceover/i.test(prefix)) {
        errors.push(
          `dialogue #${i + 1} is a voiceover; the text before <d> must contain the exact phrase "says in an off-screen voiceover"`
        )
      }
      const after = text.slice(blockStart + m[0].length, blockStart + m[0].length + 260)
      if (!(/lips?\b/i.test(after) && /remain/i.test(after) && /closed/i.test(after))) {
        errors.push(
          `dialogue #${i + 1} is a voiceover; right after </d> state that the on-screen character's lips remain completely closed`
        )
      }
    }
  }
  const withoutD = text.replace(/<d>[\s\S]*?<\/d>/g, '')
  const seen = new Set<string>()
  for (const e of expected) {
    const line = e.line.trim()
    if (line.length < 2 || seen.has(line)) continue
    seen.add(line)
    if (withoutD.includes(line)) {
      errors.push(
        `dialogue line "${line}" must appear only inside its own <d> block; remove the duplicate outside <d>`
      )
    }
  }
  const strippedQuotes = withoutD.replace(QUOTED_SPAN_RE, '')
  if (CJK_LEAK_RE.test(strippedQuotes)) {
    errors.push(
      'Chinese characters or full-width punctuation appear outside <d>...</d> and outside double-quoted on-screen text; write all prose in English'
    )
  }
  return [...new Set(errors)]
}

/** Strip accidental markdown fences / outer whitespace from a model answer. */
export function cleanH3PromptText(raw: string): string {
  let text = (raw ?? '').replace(/\r\n/g, '\n').trim()
  if (text.startsWith('```')) {
    text = text.replace(/^```[^\n]*\n?/, '').trimStart()
  }
  if (text.endsWith('```')) {
    text = text.slice(0, -3).trimEnd()
  }
  return text
}

/** System prompt for the text model: the H3 skeleton and all hard rules. */
export function buildH3SystemPrompt(mode: H3PromptMode, durationSec = 5): string {
  const structure =
    mode === 't2va'
      ? [
          'Exactly these three sections, each heading starting at column 0, in this order, one blank line between sections:',
          'integrated_multimodal_description: [Shot 1] ...prose...',
          'overall_soundscape: ...prose...',
          'non_diegetic_music: ...prose or N/A...'
        ].join('\n')
      : mode === 'i2va'
        ? [
            'Line 1 (exact, nothing else on this line):',
            H3_I2VA_ALIGNMENT,
            'Line 2: completely empty.',
            'Then exactly these three sections, each heading starting at column 0, in this order, one blank line between sections:',
            'integrated_multimodal_description: [Shot 1] ...prose...',
            'overall_soundscape: ...prose...',
            'non_diegetic_music: ...prose or N/A...'
          ].join('\n')
        : mode === 'fl2va'
          ? [
              'Line 1 (exact, nothing else on this line):',
              fl2vaAlignmentLine(durationSec),
              'Line 2: completely empty.',
              'Then exactly these three sections, each heading starting at column 0, in this order, one blank line between sections:',
              'integrated_multimodal_description: [Shot 1] ...prose...',
              'overall_soundscape: ...prose...',
              'non_diegetic_music: ...prose or N/A...'
            ].join('\n')
          : [
              'Exactly these six sections, headings starting at column 0, in this order, one blank line between sections:',
              'subject_definitions:',
              '<Picture 1> is the first frame of [Shot 1], showing ...',
              '<Video 1> is the 3D previz reference video for [Shot 1], providing its camera movement, blocking and timing.',
              '',
              'summary:',
              '[keyframe completion + reference generation] ...one English paragraph...',
              '',
              'retention_analysis:',
              '<Picture 1> ([Shot 1] first frame): fully_preserved - ...',
              '<Video 1> (camera movement and blocking timing): weak_reference - ...',
              '',
              'detailed_description:',
              'One or two English sentences establishing the visual style and palette.',
              '[Shot 1] ...prose...',
              '',
              'overall_soundscape: ...prose...',
              '',
              'non_diegetic_music: ...prose or N/A...'
            ].join('\n')

  const modeRule =
    mode === 't2va'
      ? '- T2VA: no image reference. The main description starts with "[Shot 1]" immediately followed by the overall visual style, the opening composition and shot scale; build the whole audiovisual timeline from the text.'
      : mode === 'i2va'
        ? '- I2VA: <Picture 1> is the actual first frame at 0.00 seconds. The main description starts with "[Shot 1]" immediately followed by the overall visual style and the opening composition and shot scale; anchor identity, clothing, props, lighting and positions to what the keyframe shows; then describe only what develops forward: action onset, continuous change, reaction and result. Keep everything consistent with <Picture 1>.'
        : mode === 'fl2va'
          ? '- FL2VA: <Picture 1> is the opening frame at 0.00 seconds and <Picture 2> is the closing frame at the end of the video. The main description starts with "[Shot 1]" immediately followed by the overall visual style, the opening composition and shot scale; start exactly at the pose, framing and lighting of <Picture 1>; describe one continuous path of action and camera movement that lands exactly on the pose, framing and lighting of <Picture 2> at the final moment.'
          : '- Ref2VA: <Picture 1> is the opening frame; <Video 1> is a grey 3D previz clip that supplies only camera movement, blocking and timing. The live-action look, characters, wardrobe and set all come from <Picture 1>. Reproduce the previz camera path in natural English. Never describe the result as grey models or previz models.'

  const refRule =
    mode === 't2va'
      ? '- Reference labels: none. Never write <Picture N>, <Video N>, <Subject N> or <Audio N>.'
      : mode === 'fl2va'
        ? '- Reference labels: use only <Picture 1> and <Picture 2>. Never define or mention <Subject N>, <Audio N>, <Picture 3+>, or <Video N>.'
        : mode === 'i2va'
          ? '- Reference labels: use only <Picture 1>. Never define or mention <Subject N>, <Audio N>, <Picture 2+>, or <Video N>.'
          : '- Reference labels: use only <Picture 1> and <Video 1>. Never define or mention <Subject N>, <Audio N>, <Picture 2>, or <Video 2>.'

  return [
    'You write the final production video prompt for MiniMax-H3 from ONE storyboard shot. Output ONLY the prompt text: no preamble, no explanation, no markdown.',
    '',
    '## Required output skeleton (a strict validator checks every point)',
    structure,
    '',
    '## Global rules',
    '- Write all prose in English. Chinese characters are allowed ONLY inside <d>...</d> dialogue and inside double quotes for text physically visible on screen (for example a shop sign reading "..."). Never write Chinese characters or full-width punctuation anywhere else. Write personal names in pinyin (for example Lin Wan).',
    '- Single continuous shot: use only [Shot 1]. Never write [Shot 2] or any cut. Never write a timestamp right after [Shot 1] (no "[Shot 1] At ..."). You may mention clock times inside sentences, for example "At 00:00.300, ...".',
    '- Never use the beat separator ||, template placeholders such as {{Mixed 1}}, Chinese field labels, or time-range labels.',
    modeRule,
    refRule,
    '- Camera movement is a natural English sentence inside the prose, built from: Push In / Pull Out / Zoom In / Zoom Out / Pan Left / Pan Right / Truck Left / Truck Right / Tilt Up / Tilt Down / Pedestal Up / Pedestal Down / Arc Shot / Tracking Shot / Static Shot / Shake Slightly / Shake Strongly / POV / Roll Clockwise / Roll Counterclockwise, optionally with "with small amplitude" or "with large amplitude" and "at slow speed" or "at fast speed". Never stack camera labels at the end of a sentence.',
    '- Translate the Chinese storyboard values (action, blocking, expression, lighting, sound, tone) into vivid, concrete English prose. Never leave Chinese text in the prose.',
    '',
    '## Dialogue rules (most critical: audio and lip-sync alignment depend on them)',
    '- The Dialogue table is authoritative: exact order, exact words, exact timing, exact speaker IDs. Place every listed line exactly once, in the listed order, at its stated start time inside the shot.',
    '- Wrap each line as <d>[Language] original text</d>. Inside <d> copy the line CHARACTER-FOR-CHARACTER, including every punctuation mark, and add nothing: no translation, no quotes, no notes, no speaker name, no extra spaces. Use the language tag given in the table ([Chinese] or [English]).',
    '- Right before each <d> block identify the speaker with the table ID in parentheses, for example "Lin Wan (S1)". At a speaker\'s first line add a short voice description: gender and age impression, vocal timbre and delivery, drawn from the tone field.',
    '- mode=spoken: an on-screen character really speaks. Introduce the line with a speech verb, for example "... (S1) says: <d>...</d>" or "... says, <d>...</d>" (says / whispers / murmurs / asks / replies / answers / exclaims / shouts / continues / adds). Describe the lips moving in sync with the words.',
    '- mode=voiceover (off-screen voice or inner thought): the words are heard but the character does not lip-move. The text before <d> MUST contain the exact phrase "says in an off-screen voiceover", for example "The shop assistant (S2) says in an off-screen voiceover: <d>...</d>". Immediately after </d> add a clause that the on-screen character\'s lips remain completely closed, for example "while Lin Wan\'s lips remain completely closed." Never introduce a voiceover line as an on-screen character speaking.',
    '- Timing: land each line at its own start time and write the moment explicitly in prose, for example "At 00:01.200, Lin Wan (S1) turns to the counter and says: <d>...</d>". Fill the gaps between lines with visible silent action, reactions and ambience so the action fills the whole duration. Never reorder lines, never shift a line into another line\'s slot, never invent dialogue, and never repeat a dialogue line outside its own <d> block.',
    '- Characters without a listed speaker ID stay silent in this shot; their lips stay closed, especially while a voiceover plays.',
    '',
    '## Sound rules',
    '- overall_soundscape: 1 to 4 English sentences covering ambience, physical action sounds and non-verbal human sounds across the whole video (wind, rain, footsteps, fabric, impacts, breathing). Do not repeat dialogue or voice content here. When a rhythmic sound repeats (clock, drip, typing, engine), pin it positively: for example "one soft tick per second, evenly spaced, at real-time speed".',
    '- non_diegetic_music: 1 to 3 English sentences on instrumentation, tempo, rhythm and dynamics of audience-only background score. Write exactly N/A when the Sound field does not describe background music; never invent music. Music audible to the characters (radio, phone, TV) belongs in the main description instead.',
    '',
    '## Style and length',
    '- Open the main description with concrete style words (for example "Live-action, cinematic") and the shot scale (extreme wide / wide / full / medium / close / extreme close-up).',
    '- Ref2VA detailed_description should run about 350-500 English words with rich visible detail and one coherent timeline. Never mention these rules or the storyboard format itself.',
    ''
  ].join('\n')
}

export interface H3UserPromptInput {
  shot: FilmShot
  spec: H3PromptSpec
  storyboard?: Partial<Pick<FilmStoryboard, 'style' | 'genreId' | 'title'>> | null
  castRefs?: readonly FilmCastEntry[]
  prevShot?: FilmShot | null
  previzVideoSpec?: string
}

/** User prompt: the shot data, cast references, dialogue table and timing plan. */
export function buildH3UserPrompt(input: H3UserPromptInput): string {
  const { shot, spec } = input
  const L: string[] = []
  L.push(`Write the complete MiniMax-H3 prompt for this shot in ${H3_MODE_LABEL[spec.mode]} mode.`)
  L.push('')
  L.push('## Shot')
  L.push(`- Shot id: ${shot.id} (${shot.title || 'untitled'})`)
  L.push(
    `- Duration: ${spec.durationSec} seconds; the video runs from 00:00.000 to ${formatH3Time(spec.durationSec)}. Pace the visible action and sound to fill the whole duration.`
  )
  if (shot.timeRange) L.push(`- Time range inside the episode: ${shot.timeRange}`)
  if (input.storyboard?.title) L.push(`- Series title: ${input.storyboard.title}`)
  if (input.storyboard?.style) L.push(`- Storyboard visual style: ${input.storyboard.style}`)
  if (input.storyboard?.genreId) L.push(`- Genre id: ${input.storyboard.genreId}`)
  L.push(
    `- Shot scale: ${shot.shotSize || '(unspecified)'}; camera angle: ${shot.angle || '(unspecified)'}${shot.focalLength ? `; focal length: ${shot.focalLength}` : ''}; camera movement: ${shot.cameraMove || '(unspecified)'}`
  )
  if (input.prevShot) {
    L.push(
      `- Previous shot for continuity (${input.prevShot.id}): action: ${input.prevShot.action || '-'}; blocking and pose: ${input.prevShot.blockingAndPose || '-'}; expression: ${input.prevShot.expression || '-'}`
    )
  }
  const cast = input.castRefs ?? []
  if (cast.length) {
    L.push('')
    L.push(
      '## Appearance references (keep these people, places and props consistent; describe them in English)'
    )
    for (const c of cast) {
      const bits = [
        c.kind,
        c.stateCode ? `state/outfit ${c.stateCode}` : '',
        c.description,
        c.heightCm ? `height ${c.heightCm}cm` : '',
        c.consistencyAnchors?.length ? `anchors: ${c.consistencyAnchors.join('; ')}` : ''
      ]
        .filter(Boolean)
        .join(' | ')
      L.push(`- ${c.name}: ${bits.slice(0, 700)}`)
    }
  }
  if (spec.mode === 'ref2va') {
    L.push('')
    L.push('## 3D previz reference video (<Video 1>) camera spec')
    L.push(
      input.previzVideoSpec?.trim() ||
        'Follow the camera movement visible in the previz reference video <Video 1>.'
    )
  }
  L.push('')
  L.push('## Visual content (Chinese storyboard values: translate into English prose)')
  L.push(`- Location: ${shot.location || '(unspecified)'}`)
  L.push(`- On-screen characters: ${shot.characters.join(', ') || '(none)'}`)
  if (shot.props?.length) L.push(`- Props: ${shot.props.join(', ')}`)
  L.push(`- Visible action: ${shot.action || shot.imagePrompt || '(unspecified)'}`)
  if (shot.blockingAndPose) L.push(`- Blocking and pose: ${shot.blockingAndPose}`)
  if (shot.subjectPosition) L.push(`- Subject position in frame: ${shot.subjectPosition}`)
  if (shot.expression) L.push(`- Expression: ${shot.expression}`)
  if (shot.lighting) L.push(`- Lighting: ${shot.lighting}`)
  L.push(`- Sound notes (ambience, sound effects, any music): ${shot.sound || '(unspecified)'}`)

  L.push('')
  const dlg = spec.dialogue
  if (!dlg.length) {
    L.push('## Dialogue')
    L.push(
      'No dialogue in this shot. Do not write any <d> block. Keep every on-screen character silent with lips closed.'
    )
  } else {
    L.push('## Dialogue table (authoritative order, words and timing)')
    for (const d of dlg) {
      const kind =
        d.mode === 'spoken'
          ? 'spoken (on-screen character speaks, lips move)'
          : `voiceover (${d.mode === 'inner' ? 'inner thought' : 'off-screen voice'}; on-screen lips stay closed)`
      L.push(
        `#${d.index} | speakerId (${d.speakerId}) | speaker: ${d.speaker} | mode: ${kind} | start ${formatH3Time(d.startSec)} | end ${formatH3Time(d.endSec)} | tone: ${d.tone || '(neutral)'} | language tag: ${d.languageTag}`
      )
      L.push(`    line (verbatim inside <d>${d.languageTag} ...</d>): ${d.line}`)
    }
    L.push('')
    L.push('## Timing plan (from the start of this shot)')
    let cursor = 0
    for (const d of dlg) {
      if (d.startSec > cursor + 0.05) {
        L.push(
          `- ${formatH3Time(cursor)} to ${formatH3Time(d.startSec)}: no dialogue, fill with visible silent action, reaction or ambience`
        )
      }
      L.push(
        d.mode === 'spoken'
          ? `- ${formatH3Time(d.startSec)} to ${formatH3Time(d.endSec)}: line #${d.index}, spoken on screen by (${d.speakerId}) ${d.speaker} (lips move with the words)`
          : `- ${formatH3Time(d.startSec)} to ${formatH3Time(d.endSec)}: line #${d.index}, voiceover by (${d.speakerId}) ${d.speaker} (on-screen lips stay completely closed)`
      )
      cursor = Math.max(cursor, d.endSec)
    }
    if (cursor < spec.durationSec - 0.05) {
      L.push(
        `- ${formatH3Time(cursor)} to ${formatH3Time(spec.durationSec)}: no dialogue, closing reaction and visible action settling`
      )
    }
  }
  L.push('')
  L.push('Return only the final prompt text in the required skeleton. No code fences, no notes.')
  return L.join('\n')
}

export interface H3FallbackInput {
  storyboard?: Pick<FilmStoryboard, 'style'> | null
  prevShot?: FilmShot | null
  previzVideoSpec?: string
}

/**
 * Deterministic fallback prompt: keeps the H3 skeleton, the speaker IDs and the verbatim <d>
 * dialogue blocks, but uses the raw storyboard fields as prose. Used only when no text model
 * is configured or the model output still fails validation after one repair.
 */
export function buildH3FallbackPrompt(
  shot: FilmShot,
  spec: H3PromptSpec,
  opts: H3FallbackInput = {}
): string {
  const style = [opts.storyboard?.style?.trim(), 'Live-action', 'cinematic']
    .filter(Boolean)
    .join(', ')
  const framing = [shot.shotSize, shot.angle, shot.focalLength]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' ')
  const scene = [
    shot.location?.trim(),
    shot.action?.trim() || shot.imagePrompt?.trim(),
    shot.blockingAndPose?.trim()
  ]
    .filter(Boolean)
    .join('. ')
  const detail = [shot.subjectPosition, shot.expression, shot.lighting]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join('. ')
  const camera = shot.cameraMove?.trim()
  const castNames = (shot.characters ?? []).join(', ')
  const onScreen = castNames || 'the on-screen character'

  const segments: string[] = []
  segments.push(`[Shot 1] ${style}.`)
  const opening = [framing, scene, detail, camera].filter(Boolean).join('. ')
  if (opening) segments.push(opening.endsWith('.') ? opening : `${opening}.`)
  if (castNames) segments.push(`On-screen characters: ${castNames}.`)
  for (const d of spec.dialogue) {
    if (d.mode === 'spoken') {
      segments.push(`${d.speaker} (${d.speakerId}) says: <d>${d.languageTag} ${d.line}</d>`)
    } else {
      segments.push(
        `${d.speaker} (${d.speakerId}) says in an off-screen voiceover: <d>${d.languageTag} ${d.line}</d> while ${onScreen}'s lips remain completely closed.`
      )
    }
  }
  const body = segments
    .join(' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
  const sound = shot.sound?.trim()
  const soundscape = sound
    ? `${sound}${shot.location ? `. ${shot.location}` : ''}.`
    : 'Natural ambience and physical action sounds matching the scene.'

  if (spec.mode === 't2va') {
    return [
      `integrated_multimodal_description: ${body}`,
      '',
      `overall_soundscape: ${soundscape}`,
      '',
      'non_diegetic_music: N/A'
    ].join('\n')
  }
  if (spec.mode === 'i2va') {
    return [
      H3_I2VA_ALIGNMENT,
      '',
      `integrated_multimodal_description: ${body}`,
      '',
      `overall_soundscape: ${soundscape}`,
      '',
      'non_diegetic_music: N/A'
    ].join('\n')
  }
  if (spec.mode === 'fl2va') {
    return [
      fl2vaAlignmentLine(spec.durationSec),
      '',
      `integrated_multimodal_description: ${body} The shot opens exactly on <Picture 1> and lands exactly on <Picture 2> at the end of the video.`,
      '',
      `overall_soundscape: ${soundscape}`,
      '',
      'non_diegetic_music: N/A'
    ].join('\n')
  }
  const previz = opts.previzVideoSpec?.trim().replace(/\.+$/, '')
  const styleSentence = `${style}.`
  const bodyForRef = body.replace(`[Shot 1] ${styleSentence}`, '[Shot 1]')
  const detailed = [
    styleSentence,
    bodyForRef,
    `The shot opens on <Picture 1> and follows the camera movement and timing established by <Video 1>${previz ? `: ${previz}` : ''}.`
  ].join(' ')
  return [
    'subject_definitions:',
    '<Picture 1> is the first frame of [Shot 1], showing the opening composition of the shot.',
    '<Video 1> is the 3D previz reference video for [Shot 1], providing its camera movement, blocking and timing.',
    '',
    'summary:',
    '[keyframe completion + reference generation] The shot starts from <Picture 1> and follows the camera movement and timing of <Video 1>.',
    '',
    'retention_analysis:',
    '<Picture 1> ([Shot 1] first frame): fully_preserved - the opening composition, characters, wardrobe and lighting stay as shown in the keyframe.',
    '<Video 1> (camera movement and blocking timing): weak_reference - only the camera path, blocking and pacing are referenced.',
    '',
    'detailed_description:',
    detailed,
    '',
    `overall_soundscape: ${soundscape}`,
    '',
    'non_diegetic_music: N/A'
  ].join('\n')
}

/**
 * Compose the final H3 prompt for one shot: text-model rewrite -> strict validation ->
 * one repair round -> deterministic fallback. Never throws for model/validation failures (only
 * abort errors raised by checkAbort propagate).
 */
export async function composeH3VideoPrompt(
  input: ComposeH3VideoPromptInput
): Promise<H3PromptResult> {
  const { shot, mode } = input
  const spec = buildH3PromptSpec(shot, mode)
  const hashInput: H3PromptHashInput = {
    mode,
    ...(input.storyboard ? { storyboard: input.storyboard } : {}),
    ...(input.castRefs ? { castRefs: input.castRefs } : {}),
    ...(input.prevShot ? { prevShot: input.prevShot } : {}),
    ...(input.previzVideoSpec ? { previzVideoSpec: input.previzVideoSpec } : {})
  }
  const inputHash = h3PromptInputHash(shot, hashInput)
  const fallback = buildH3FallbackPrompt(shot, spec, hashInput)

  if (!input.generateText) {
    return {
      mode,
      prompt: fallback,
      source: 'fallback',
      issues: ['no text model available'],
      inputHash
    }
  }
  const system = buildH3SystemPrompt(mode, spec.durationSec)
  const userPrompt = buildH3UserPrompt({
    shot,
    spec,
    ...(input.storyboard ? { storyboard: input.storyboard } : {}),
    ...(input.castRefs ? { castRefs: input.castRefs } : {}),
    ...(input.prevShot ? { prevShot: input.prevShot } : {}),
    ...(input.previzVideoSpec ? { previzVideoSpec: input.previzVideoSpec } : {})
  })
  const callLlm = async (prompt: string): Promise<string> => {
    const res = await input.generateText!({
      prompt,
      system,
      ...(input.model ? { model: input.model } : {}),
      ...(input.providerInstanceId ? { providerInstanceId: input.providerInstanceId } : {})
    })
    input.checkAbort?.()
    return cleanH3PromptText(res.text)
  }

  try {
    const first = await callLlm(userPrompt)
    const issues = validateH3Prompt(first, spec)
    if (issues.length === 0) {
      return { mode, prompt: first, source: 'llm', issues: [], inputHash }
    }
    const repairPrompt = [
      userPrompt,
      '',
      '---',
      'Your previous answer failed the format checks below. Fix every problem and return the complete corrected prompt only, in the same required format.',
      ...issues.map((e, i) => `${i + 1}. ${e}`),
      '---',
      'Previous answer:',
      first.slice(0, 12000)
    ].join('\n')
    const second = await callLlm(repairPrompt)
    const issues2 = validateH3Prompt(second, spec)
    if (issues2.length === 0) {
      return { mode, prompt: second, source: 'llm-repair', issues: [], inputHash }
    }
    return { mode, prompt: fallback, source: 'fallback', issues: issues2, inputHash }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    const message = err instanceof Error ? err.message : String(err)
    return { mode, prompt: fallback, source: 'fallback', issues: [message], inputHash }
  }
}

// ——— General video node (free instruction, no storyboard shot) ———

export interface H3InstructionShotInput {
  /** The instruction text as the user wrote it (may contain timing lines and quoted dialogue). */
  instruction: string
  /** Extra upstream text (script / notes) appended after the instruction. */
  incomingText?: string
  /** Requested clip length in seconds (already clamped to the model's supported durations). */
  durationSec?: number
  /** Optional visual style anchor from the storyboard / series. */
  style?: string
}

/** Beat marker "0-2秒：" may sit at a line start or inline after scene-setting prose. */
const H3_TIMING_MARKER_RE =
  /(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—~至到]\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[:：]\s*/g // cjk-ok
const H3_QUOTED_DIALOGUE_RE = /[“「]([^”」]{2,120})[”」]/g // cjk-ok
const H3_SPEAKER_LABEL_RE = /([^\s:：，。！？；、,.!?;]{1,12})\s*[:：]\s*/g
const H3_SPEECH_VERB_RE =
  /(?:开口说|低声说|大声说|应和|说道|问道|喊道|叫道|接着说|继续说|开口|说|问|喊|叫|道)/ // cjk-ok
const H3_PRONOUN_RE = /^(?:她|他|她们|他们|它|旁白|画外音)$/ // cjk-ok
const H3_CAST_HINT_RE =
  /([\u4e00-\u9fa5]{2,4})(?:穿着|站在|坐在|走进|停在|撑着|看着|转身|低头|抬眼|笑)/g // cjk-ok

/**
 * Rebuild a free-form video instruction into a pseudo FilmShot so it goes through the same
 * strict H3 grammar as film shots. Handles the two things H3 cares about most:
 * 1. timed beats ("0-2秒：他抬眼看向她…") become dialogue start times and action pacing;
 * 2. quoted lines («“其实我一直”») become verbatim <d> dialogue entries in spoken order.
 */
export function h3ShotFromInstruction(input: H3InstructionShotInput): FilmShot {
  const raw = [input.instruction?.trim(), input.incomingText?.trim()].filter(Boolean).join('\n\n')
  const durationSec =
    Number.isFinite(input.durationSec) && (input.durationSec as number) > 0
      ? Math.round(input.durationSec as number)
      : 5

  const clamp = (n: number): number => Math.max(0, Math.min(durationSec, n))
  const beats: Array<{ startSec: number; endSec: number; text: string }> = []
  const actionLines: string[] = []
  const markers = Array.from(raw.matchAll(H3_TIMING_MARKER_RE))
  for (let i = 0; i < markers.length; i += 1) {
    const marker = markers[i]!
    const bodyStart = (marker.index ?? 0) + marker[0].length
    const bodyEnd = markers[i + 1]?.index ?? raw.length
    const text = raw.slice(bodyStart, bodyEnd).trim()
    if (!text) continue
    const startSec = clamp(Number(marker[1]))
    const endSec = Math.max(startSec, clamp(Number(marker[2])))
    beats.push({ startSec, endSec, text })
  }
  if (markers.length) {
    // 首个分拍标记之前的句子是场景设定，保留进动作描述
    const head = raw.slice(0, markers[0]!.index ?? 0).trim()
    if (head) actionLines.push(head)
  } else {
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed) actionLines.push(trimmed)
    }
  }

  const dialogue: FilmShot['dialogue'] = []
  const speakers: string[] = []
  const castHints: string[] = []
  for (const m of raw.matchAll(H3_CAST_HINT_RE)) {
    const name = m[1]!.trim()
    if (!castHints.includes(name)) castHints.push(name)
  }
  const collect = (text: string, startSec: number, endSec: number): void => {
    const matches = Array.from(text.matchAll(H3_QUOTED_DIALOGUE_RE))
    const span = Math.max(0, endSec - startSec)
    matches.forEach((m, k) => {
      // 取引号前最近的「某某说：」标签，而不是行首标签（一句里可能有多句对白）
      const before = text.slice(0, m.index)
      const labels = Array.from(before.matchAll(H3_SPEAKER_LABEL_RE))
      const lastLabel = labels[labels.length - 1]
      // 标签形如「林晚开口说」：取首个说读动词之前的名字部分
      let speaker = (lastLabel?.[1] ?? '').trim().split(H3_SPEECH_VERB_RE)[0]!.trim()
      if (!speaker || H3_PRONOUN_RE.test(speaker)) {
        // 她说 / 他问道 之类：用指令里出现过的第一个具名角色代替，避免把对白错记成旁白
        speaker = castHints[0] ?? 'the on-screen character'
      }
      if (!speakers.includes(speaker)) speakers.push(speaker)
      dialogue.push({
        speaker,
        line: m[1]!.trim(),
        // 无分拍时间时留空，由 H3 spec 按语速顺序排布，避免多句同时从 0 秒开始
        ...(span > 0
          ? {
              startSec: startSec + (span * k) / matches.length,
              endSec: startSec + (span * (k + 1)) / matches.length
            }
          : {})
      })
    })
  }

  if (beats.length) {
    for (const beat of beats) collect(beat.text, beat.startSec, beat.endSec)
  } else {
    collect(raw, 0, 0)
  }

  const action = beats.length
    ? [...actionLines, ...beats.map((b) => b.text)].join(' ')
    : actionLines.join(' ')
  return {
    id: 'video-instruction',
    order: 1,
    sceneId: 'scene-1',
    title: '',
    shotSize: '',
    angle: '',
    cameraMove: '',
    durationSec,
    characters: speakers,
    location: '',
    props: [],
    action: action || raw,
    dialogue,
    sound: '',
    transition: 'cut',
    imagePrompt: action || raw,
    videoPrompt: raw,
    status: 'draft'
  }
}

/**
 * Compose the H3 prompt for the general video node (no storyboard). The text model gets the
 * instruction plus the H3 grammar; validation and fallback behave exactly like film shots.
 */
export async function composeH3InstructionPrompt(input: {
  shotInput: H3InstructionShotInput
  mode: H3PromptMode
  generateText?: H3GenerateText
  model?: string
  providerInstanceId?: string
  checkAbort?: () => void
  style?: string
}): Promise<H3PromptResult> {
  const shot = h3ShotFromInstruction(input.shotInput)
  const styleText = input.style?.trim()
  return composeH3VideoPrompt({
    mode: input.mode,
    shot,
    ...(styleText ? { storyboard: { style: styleText, genreId: '' } } : {}),
    ...(input.generateText ? { generateText: input.generateText } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.providerInstanceId ? { providerInstanceId: input.providerInstanceId } : {}),
    ...(input.checkAbort ? { checkAbort: input.checkAbort } : {})
  })
}
